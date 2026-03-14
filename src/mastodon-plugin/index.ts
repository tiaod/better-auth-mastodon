import type { BetterAuthPlugin, AuthContext } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { APIError } from "better-auth/api";
import { z } from "zod";

/**
 * Mastodon OAuth 配置选项
 */
export interface MastodonPluginOptions {
  /**
   * 应用名称（注册时使用）
   */
  appName: string;
  /**
   * 应用网站 URL（注册时使用）
   */
  appWebsite?: string;
  /**
   * 回调 URL 基础路径
   * 例如: http://localhost:3000/api/auth/mastodon/callback
   */
  redirectUri: string;
  /**
   * 请求的权限范围，默认 "read"
   */
  scope?: string;
  /**
   * 是否在数据库中查找已有应用
   * 默认 true
   */
  useDatabase?: boolean;
}

/**
 * Mastodon 应用数据库记录
 */
interface MastodonAppRecord {
  id: string;
  domain: string;
  appName: string;
  website: string | null;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
  vapidKey: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Mastodon 应用注册响应
 */
interface MastodonAppRegistration {
  id: string;
  name: string;
  website: string | null;
  redirect_uri: string;
  client_id: string;
  client_secret: string;
  vapid_key: string | null;
}

/**
 * Mastodon 用户信息响应
 */
interface MastodonAccount {
  id: string;
  username: string;
  acct: string;
  display_name: string;
  locked: boolean;
  bot: boolean;
  discoverable: boolean;
  group: boolean;
  created_at: string;
  note: string;
  url: string;
  avatar: string;
  avatar_static: string;
  header: string;
  header_static: string;
  followers_count: number;
  following_count: number;
  statuses_count: number;
  last_status_at: string | null;
  noindex?: boolean;
  emojis: any[];
  roles: any[];
  fields: any[];
}

/**
 * Mastodon OAuth Token 响应
 */
interface MastodonTokenResponse {
  access_token: string;
  token_type: string;
  scope: string;
  created_at: number;
}

/**
 * 生成 PKCE 验证码
 */
function generateCodeVerifier(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return btoa(String.fromCharCode(...array))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}

/**
 * 生成 PKCE 挑战码
 */
async function generateCodeChallenge(verifier: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}

/**
 * 生成随机状态码
 */
function generateState(): string {
  const array = new Uint8Array(16);
  crypto.getRandomValues(array);
  return btoa(String.fromCharCode(...array))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}

/**
 * 规范化域名
 */
function normalizeDomain(domain: string): string {
  return domain.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

/**
 * 在 Mastodon 实例上注册应用
 * 参考: https://docs.joinmastodon.org/methods/apps/#create
 */
async function registerMastodonApp(
  domain: string,
  appName: string,
  redirectUri: string,
  scope: string,
  website?: string
): Promise<MastodonAppRegistration> {
  const baseUrl = `https://${domain}`;

  const response = await fetch(`${baseUrl}/api/v1/apps`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_name: appName,
      redirect_uris: redirectUri,
      scopes: scope,
      ...(website && { website }),
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`应用注册失败: ${error}`);
  }

  return response.json();
}

/**
 * 获取或创建 Mastodon 应用
 * 优先从数据库查找，如果不存在则自动注册
 */
async function getOrCreateMastodonApp(
  ctx: AuthContext,
  domain: string,
  appName: string,
  redirectUri: string,
  scope: string,
  website?: string
): Promise<MastodonAppRegistration> {
  const adapter = ctx.adapter;

  // 1. 尝试从数据库查找已有应用
  const existingApps = await adapter.findMany({
    model: "mastodonApp",
    where: [
      { field: "domain", value: domain },
      { field: "appName", value: appName },
    ],
  });

  if (existingApps && existingApps.length > 0) {
    const app = existingApps[0] as MastodonAppRecord;
    return {
      id: app.id,
      name: app.appName,
      website: app.website,
      redirect_uri: app.redirectUri,
      client_id: app.clientId,
      client_secret: app.clientSecret,
      vapid_key: app.vapidKey,
    };
  }

  // 2. 数据库中没有，向 Mastodon 注册新应用
  const registeredApp = await registerMastodonApp(
    domain,
    appName,
    redirectUri,
    scope,
    website
  );

  // 3. 保存到数据库
  await adapter.create({
    model: "mastodonApp",
    data: {
      domain,
      appName,
      website: website || null,
      redirectUri: registeredApp.redirect_uri,
      clientId: registeredApp.client_id,
      clientSecret: registeredApp.client_secret,
      vapidKey: registeredApp.vapid_key,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  });

  return registeredApp;
}

/**
 * Mastodon 登录插件
 *
 * 实现 OAuth 2.0 授权码流程，支持 PKCE 扩展
 * 支持多实例动态域名
 * 支持应用自动注册并保存到数据库
 * 参考: https://docs.joinmastodon.org/spec/oauth/
 */
export const mastodonPlugin = (options: MastodonPluginOptions) => {
  const {
    appName,
    appWebsite,
    redirectUri,
    scope = "read",
    useDatabase = true,
  } = options;

  return {
    id: "mastodon",

    /**
     * 定义数据库 Schema
     * 添加 Mastodon 应用表和用户扩展字段
     */
    schema: {
      /**
       * Mastodon 应用表
       * 存储注册的 OAuth 应用信息
       */
      mastodonApp: {
        fields: {
          domain: {
            type: "string",
            required: true,
          },
          appName: {
            type: "string",
            required: true,
          },
          website: {
            type: "string",
            required: false,
          },
          redirectUri: {
            type: "string",
            required: true,
          },
          clientId: {
            type: "string",
            required: true,
          },
          clientSecret: {
            type: "string",
            required: true,
          },
          vapidKey: {
            type: "string",
            required: false,
          },
          createdAt: {
            type: "date",
            required: true,
          },
          updatedAt: {
            type: "date",
            required: true,
          },
        },
      },
      /**
       * 用户表扩展
       */
      user: {
        fields: {
          mastodonId: {
            type: "string",
            required: false,
            unique: true,
          },
          mastodonUsername: {
            type: "string",
            required: false,
          },
          mastodonDisplayName: {
            type: "string",
            required: false,
          },
          mastodonAvatar: {
            type: "string",
            required: false,
          },
          mastodonUrl: {
            type: "string",
            required: false,
          },
          mastodonAccessToken: {
            type: "string",
            required: false,
          },
          mastodonDomain: {
            type: "string",
            required: false,
          },
        },
      },
    },

    /**
     * 定义 API 端点
     */
    endpoints: {
      /**
       * 获取 Mastodon 授权 URL
       * GET /api/auth/mastodon/authorize?domain=mastodon.social
       *
       * 如果应用未注册，会自动注册并保存到数据库
       */
      mastodonAuthorize: createAuthEndpoint(
        "/mastodon/authorize",
        {
          method: "GET",
          query: z.object({
            domain: z.string(),
          }),
        },
        async (ctx) => {
          const { domain } = ctx.query;
          const normalizedDomain = normalizeDomain(domain);
          const baseUrl = `https://${normalizedDomain}`;

          let clientId: string;

          if (useDatabase) {
            // 从数据库获取或自动注册应用
            const app = await getOrCreateMastodonApp(
              ctx.context,
              normalizedDomain,
              appName,
              redirectUri,
              scope,
              appWebsite
            );
            clientId = app.client_id;
          } else {
            // 直接注册应用（不保存到数据库）
            const app = await registerMastodonApp(
              normalizedDomain,
              appName,
              redirectUri,
              scope,
              appWebsite
            );
            clientId = app.client_id;
          }

          // 生成 PKCE 参数
          const codeVerifier = generateCodeVerifier();
          const codeChallenge = await generateCodeChallenge(codeVerifier);
          const state = generateState();

          // 构建授权 URL
          const params = new URLSearchParams({
            client_id: clientId,
            redirect_uri: redirectUri,
            response_type: "code",
            scope: scope,
            state: state,
            code_challenge: codeChallenge,
            code_challenge_method: "S256",
          });

          const authorizeUrl = `${baseUrl}/oauth/authorize?${params.toString()}`;

          // 返回授权 URL 和验证信息
          return ctx.json({
            url: authorizeUrl,
            state,
            codeVerifier,
            domain: normalizedDomain,
          });
        }
      ),

      /**
       * 处理 Mastodon OAuth 回调
       * POST /api/auth/mastodon/callback
       */
      mastodonCallback: createAuthEndpoint(
        "/mastodon/callback",
        {
          method: "POST",
          body: z.object({
            code: z.string(),
            state: z.string(),
            codeVerifier: z.string(),
            domain: z.string(),
          }),
        },
        async (ctx) => {
          const { code, codeVerifier, domain } = ctx.body;
          const normalizedDomain = normalizeDomain(domain);
          const baseUrl = `https://${normalizedDomain}`;

          // 获取应用配置
          let clientId: string;
          let clientSecret: string;

          if (useDatabase) {
            const apps = await ctx.context.adapter.findMany({
              model: "mastodonApp",
              where: [
                { field: "domain", value: normalizedDomain },
                { field: "appName", value: appName },
              ],
            });

            if (!apps || apps.length === 0) {
              throw new APIError("BAD_REQUEST", {
                message: `未找到 ${normalizedDomain} 的应用配置，请先调用 authorize`,
              });
            }

            const app = apps[0] as MastodonAppRecord;
            clientId = app.clientId;
            clientSecret = app.clientSecret;
          } else {
            // 非数据库模式下需要重新注册获取凭据
            // 实际应用中应该使用其他方式缓存
            throw new APIError("BAD_REQUEST", {
              message: "非数据库模式不支持直接回调，请使用 authorize 流程",
            });
          }

          // 交换授权码获取访问令牌
          const tokenResponse = await fetch(`${baseUrl}/oauth/token`, {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: new URLSearchParams({
              grant_type: "authorization_code",
              code,
              client_id: clientId,
              client_secret: clientSecret,
              redirect_uri: redirectUri,
              code_verifier: codeVerifier,
            }),
          });

          if (!tokenResponse.ok) {
            const error = await tokenResponse.text();
            throw new APIError("BAD_REQUEST", {
              message: `获取访问令牌失败: ${error}`,
            });
          }

          const tokenData: MastodonTokenResponse = await tokenResponse.json();

          // 获取用户信息
          const accountResponse = await fetch(`${baseUrl}/api/v1/accounts/verify_credentials`, {
            headers: {
              Authorization: `Bearer ${tokenData.access_token}`,
            },
          });

          if (!accountResponse.ok) {
            throw new APIError("BAD_REQUEST", {
              message: "获取用户信息失败",
            });
          }

          const account: MastodonAccount = await accountResponse.json();

          // 返回用户信息，用于后续创建或关联账户
          return ctx.json({
            mastodonId: account.id,
            username: account.username,
            displayName: account.display_name,
            avatar: account.avatar,
            url: account.url,
            accessToken: tokenData.access_token,
            scope: tokenData.scope,
            domain: normalizedDomain,
          });
        }
      ),

      /**
       * 刷新 Mastodon 访问令牌
       * POST /api/auth/mastodon/refresh
       */
      mastodonRefresh: createAuthEndpoint(
        "/mastodon/refresh",
        {
          method: "POST",
          body: z.object({
            refreshToken: z.string(),
            domain: z.string(),
          }),
        },
        async (ctx) => {
          const { refreshToken, domain } = ctx.body;
          const normalizedDomain = normalizeDomain(domain);
          const baseUrl = `https://${normalizedDomain}`;

          // 获取应用配置
          let clientId: string;
          let clientSecret: string;

          if (useDatabase) {
            const apps = await ctx.context.adapter.findMany({
              model: "mastodonApp",
              where: [
                { field: "domain", value: normalizedDomain },
                { field: "appName", value: appName },
              ],
            });

            if (!apps || apps.length === 0) {
              throw new APIError("BAD_REQUEST", {
                message: `未找到 ${normalizedDomain} 的应用配置`,
              });
            }

            const app = apps[0] as MastodonAppRecord;
            clientId = app.clientId;
            clientSecret = app.clientSecret;
          } else {
            throw new APIError("BAD_REQUEST", {
              message: "非数据库模式不支持刷新令牌",
            });
          }

          const response = await fetch(`${baseUrl}/oauth/token`, {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: new URLSearchParams({
              grant_type: "refresh_token",
              refresh_token: refreshToken,
              client_id: clientId,
              client_secret: clientSecret,
            }),
          });

          if (!response.ok) {
            throw new APIError("BAD_REQUEST", {
              message: "刷新令牌失败",
            });
          }

          const data: MastodonTokenResponse = await response.json();

          return ctx.json({
            accessToken: data.access_token,
            tokenType: data.token_type,
            scope: data.scope,
            createdAt: data.created_at,
          });
        }
      ),

      /**
       * 撤销 Mastodon 访问令牌
       * POST /api/auth/mastodon/revoke
       */
      mastodonRevoke: createAuthEndpoint(
        "/mastodon/revoke",
        {
          method: "POST",
          body: z.object({
            token: z.string(),
            domain: z.string(),
          }),
        },
        async (ctx) => {
          const { token, domain } = ctx.body;
          const normalizedDomain = normalizeDomain(domain);
          const baseUrl = `https://${normalizedDomain}`;

          // 获取应用配置
          let clientId: string;
          let clientSecret: string;

          if (useDatabase) {
            const apps = await ctx.context.adapter.findMany({
              model: "mastodonApp",
              where: [
                { field: "domain", value: normalizedDomain },
                { field: "appName", value: appName },
              ],
            });

            if (!apps || apps.length === 0) {
              throw new APIError("BAD_REQUEST", {
                message: `未找到 ${normalizedDomain} 的应用配置`,
              });
            }

            const app = apps[0] as MastodonAppRecord;
            clientId = app.clientId;
            clientSecret = app.clientSecret;
          } else {
            throw new APIError("BAD_REQUEST", {
              message: "非数据库模式不支持撤销令牌",
            });
          }

          const response = await fetch(`${baseUrl}/oauth/revoke`, {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: new URLSearchParams({
              token,
              client_id: clientId,
              client_secret: clientSecret,
            }),
          });

          if (!response.ok) {
            throw new APIError("BAD_REQUEST", {
              message: "撤销令牌失败",
            });
          }

          return ctx.json({ success: true });
        }
      ),
    },
  } satisfies BetterAuthPlugin;
};

export default mastodonPlugin;
