import type { BetterAuthClientPlugin } from "better-auth/client";
import type { mastodonPlugin } from "./index.js";

type MastodonPlugin = typeof mastodonPlugin;

/**
 * Mastodon 用户信息
 */
export interface MastodonUserInfo {
  mastodonId: string;
  username: string;
  displayName: string;
  avatar: string;
  url: string;
  accessToken: string;
  scope: string;
  domain: string;
}

/**
 * 授权响应
 */
export interface AuthorizeResponse {
  url: string;
  state: string;
  codeVerifier: string;
  domain: string;
}

/**
 * 回调响应
 */
export interface CallbackResponse {
  mastodonId: string;
  username: string;
  displayName: string;
  avatar: string;
  url: string;
  accessToken: string;
  scope: string;
  domain: string;
}

/**
 * Mastodon 客户端插件
 *
 * 提供前端 API 与服务器插件交互
 * 支持多实例动态域名
 */
export const mastodonClientPlugin = () => {
  return {
    id: "mastodon",
    $InferServerPlugin: {} as ReturnType<MastodonPlugin>,

    /**
     * 客户端方法
     */
    getActions: ($fetch: any) => ({
      /**
       * 获取 Mastodon 授权 URL
       *
       * @param domain - Mastodon 实例域名，例如 "mastodon.social"
       * @returns 授权 URL 和验证信息
       */
      async getAuthorizationUrl(domain: string): Promise<AuthorizeResponse> {
        const response = await $fetch("/mastodon/authorize", {
          method: "GET",
          query: { domain },
        });
        return response;
      },

      /**
       * 处理 Mastodon OAuth 回调
       *
       * @param code - 授权码
       * @param _state - 状态码
       * @param codeVerifier - PKCE 验证器
       * @param domain - Mastodon 实例域名
       * @returns 用户信息
       */
      async handleCallback(
        code: string,
        _state: string,
        codeVerifier: string,
        domain: string
      ): Promise<CallbackResponse> {
        const response = await $fetch("/mastodon/callback", {
          method: "POST",
          body: { code, state: _state, codeVerifier, domain },
        });
        return response;
      },

      /**
       * 刷新访问令牌
       *
       * @param refreshToken - 刷新令牌
       * @param domain - Mastodon 实例域名
       * @returns 新的令牌信息
       */
      async refreshToken(
        refreshToken: string,
        domain: string
      ): Promise<{
        accessToken: string;
        tokenType: string;
        scope: string;
        createdAt: number;
      }> {
        const response = await $fetch("/mastodon/refresh", {
          method: "POST",
          body: { refreshToken, domain },
        });
        return response;
      },

      /**
       * 撤销访问令牌
       *
       * @param token - 要撤销的令牌
       * @param domain - Mastodon 实例域名
       * @returns 是否成功
       */
      async revokeToken(
        token: string,
        domain: string
      ): Promise<{ success: boolean }> {
        const response = await $fetch("/mastodon/revoke", {
          method: "POST",
          body: { token, domain },
        });
        return response;
      },

      /**
       * 打开 Mastodon 授权窗口
       *
       * @param url - 授权 URL
       * @returns 授权码和状态
       */
      async signInWithPopup(
        url: string
      ): Promise<{ code: string; state: string }> {
        return new Promise((resolve, reject) => {
          const width = 500;
          const height = 600;
          const left = window.screenX + (window.outerWidth - width) / 2;
          const top = window.screenY + (window.outerHeight - height) / 2;

          const popup = window.open(
            url,
            "mastodon-auth",
            `width=${width},height=${height},left=${left},top=${top},toolbar=no,menubar=no`
          );

          if (!popup) {
            reject(new Error("无法打开授权窗口，请检查是否被拦截"));
            return;
          }

          // 监听消息
          const messageHandler = (event: MessageEvent) => {
            if (event.origin !== window.location.origin) return;

            if (event.data?.type === "mastodon-auth-callback") {
              window.removeEventListener("message", messageHandler);
              popup.close();

              const { code, state } = event.data;
              if (code && state) {
                resolve({ code, state });
              } else {
                reject(new Error("授权失败：未收到授权码"));
              }
            }
          };

          window.addEventListener("message", messageHandler);

          // 超时处理
          const checkClosed = setInterval(() => {
            if (popup.closed) {
              clearInterval(checkClosed);
              window.removeEventListener("message", messageHandler);
              reject(new Error("用户取消了授权"));
            }
          }, 1000);
        });
      },

      /**
       * 完整的登录流程
       *
       * @param domain - Mastodon 实例域名，例如 "mastodon.social"
       * @returns 用户信息
       */
      async signIn(domain: string): Promise<CallbackResponse> {
        // 获取授权 URL
        const authData = await this.getAuthorizationUrl(domain);

        // 打开授权窗口
        const { code, state } = await this.signInWithPopup(authData.url);

        // 处理回调
        const userInfo = await this.handleCallback(
          code,
          state,
          authData.codeVerifier,
          domain
        );

        return userInfo;
      },
    }),
  } satisfies BetterAuthClientPlugin;
};

export default mastodonClientPlugin;
