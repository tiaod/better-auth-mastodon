/**
 * Mastodon OAuth 回调处理示例
 *
 * 展示如何处理授权回调并创建/关联用户账户（支持动态域名）
 */

import { auth } from "./server.js";

/**
 * 处理 OAuth 回调
 *
 * 这个函数应该在回调路由中调用
 * 例如: /api/auth/mastodon/callback
 */
export async function handleMastodonCallback(
  code: string,
  state: string,
  codeVerifier: string,
  domain: string
) {
  try {
    // 1. 获取 Mastodon 用户信息
    const response = await fetch(
      `${process.env.BETTER_AUTH_URL}/api/auth/mastodon/callback`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ code, state, codeVerifier, domain }),
      }
    );

    if (!response.ok) {
      throw new Error("获取用户信息失败");
    }

    const mastodonUser = await response.json();

    // 2. 检查用户是否已存在（使用域名作为邮箱后缀）
    const existingUser = await auth.api.getUserByEmail({
      email: `${mastodonUser.username}@${mastodonUser.domain}`,
    });

    if (existingUser) {
      // 3a. 更新现有用户的 Mastodon 信息
      await auth.api.updateUser(existingUser.user.id, {
        mastodonId: mastodonUser.mastodonId,
        mastodonUsername: mastodonUser.username,
        mastodonDisplayName: mastodonUser.displayName,
        mastodonAvatar: mastodonUser.avatar,
        mastodonUrl: mastodonUser.url,
        mastodonAccessToken: mastodonUser.accessToken,
        mastodonDomain: mastodonUser.domain,
      });

      // 创建会话
      const session = await auth.api.createSession({
        userId: existingUser.user.id,
      });

      return {
        success: true,
        user: existingUser.user,
        session,
        isNewUser: false,
      };
    } else {
      // 3b. 创建新用户
      const newUser = await auth.api.createUser({
        email: `${mastodonUser.username}@${mastodonUser.domain}`,
        name: mastodonUser.displayName || mastodonUser.username,
        emailVerified: true, // Mastodon 已验证邮箱
        mastodonId: mastodonUser.mastodonId,
        mastodonUsername: mastodonUser.username,
        mastodonDisplayName: mastodonUser.displayName,
        mastodonAvatar: mastodonUser.avatar,
        mastodonUrl: mastodonUser.url,
        mastodonAccessToken: mastodonUser.accessToken,
        mastodonDomain: mastodonUser.domain,
      });

      // 创建会话
      const session = await auth.api.createSession({
        userId: newUser.id,
      });

      return {
        success: true,
        user: newUser,
        session,
        isNewUser: true,
      };
    }
  } catch (error) {
    console.error("处理回调失败:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "未知错误",
    };
  }
}

/**
 * Next.js API Route 示例
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { code, state, codeVerifier, domain } = body;

    if (!code || !state || !codeVerifier || !domain) {
      return Response.json(
        { error: "缺少必要参数" },
        { status: 400 }
      );
    }

    const result = await handleMastodonCallback(code, state, codeVerifier, domain);

    if (result.success) {
      return Response.json(result);
    } else {
      return Response.json(
        { error: result.error },
        { status: 500 }
      );
    }
  } catch (error) {
    return Response.json(
      { error: "服务器错误" },
      { status: 500 }
    );
  }
}
