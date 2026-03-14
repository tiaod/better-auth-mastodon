/**
 * Better Auth 客户端配置示例
 *
 * 展示如何在前端配置 Mastodon 客户端插件（支持应用自动注册）
 */

import { createAuthClient } from "better-auth/client";
import { mastodonClientPlugin } from "../src/mastodon-plugin/client.js";

/**
 * 创建认证客户端
 */
export const authClient = createAuthClient({
  // Better Auth API 基础 URL
  baseURL: "http://localhost:3000",

  // 插件配置
  plugins: [
    // Mastodon 客户端插件
    mastodonClientPlugin(),
  ],
});

/**
 * 使用示例 - 动态域名登录（应用自动注册）
 */
async function mastodonLoginExample() {
  try {
    // 让用户选择或输入 Mastodon 实例域名
    // 可以是任何 Mastodon 实例，应用会自动注册
    const domain = "mastodon.social"; // 可以是用户输入的任何实例

    // 方法 1: 使用完整的登录流程（推荐）
    // 应用会自动在 mastodon.social 上注册
    const userInfo = await authClient.mastodon.signIn(domain);
    console.log("登录成功:", userInfo);

    // 用户信息包含:
    // - mastodonId: Mastodon 用户 ID
    // - username: 用户名
    // - displayName: 显示名称
    // - avatar: 头像 URL
    // - url: Mastodon 个人主页
    // - accessToken: 访问令牌
    // - scope: 权限范围
    // - domain: Mastodon 实例域名

    // 方法 2: 分步操作（更灵活）

    // 步骤 1: 获取授权 URL（传入域名，应用自动注册）
    const authData = await authClient.mastodon.getAuthorizationUrl(domain);
    console.log("授权 URL:", authData.url);
    console.log("状态码:", authData.state);
    console.log("PKCE 验证器:", authData.codeVerifier);
    console.log("域名:", authData.domain);

    // 步骤 2: 打开授权窗口（或使用 signInWithPopup）
    // 用户授权后，会重定向到回调 URL

    // 步骤 3: 处理回调
    // 从 URL 参数获取 code 和 state
    const urlParams = new URLSearchParams(window.location.search);
    const code = urlParams.get("code");
    const state = urlParams.get("state");

    if (code && state) {
      const user = await authClient.mastodon.handleCallback(
        code,
        state,
        authData.codeVerifier,
        domain // 传入域名
      );
      console.log("用户信息:", user);
    }
  } catch (error) {
    console.error("登录失败:", error);
  }
}

/**
 * 多实例登录示例
 * 应用会在每个实例上自动注册
 */
async function multiInstanceLoginExample() {
  // 常见的 Mastodon 实例列表
  const instances = [
    { domain: "mastodon.social", name: "Mastodon Social" },
    { domain: "pawoo.net", name: "Pawoo" },
    { domain: "baraag.net", name: "Baraag" },
    { domain: "mstdn.jp", name: "Mstdn.jp" },
  ];

  // 让用户选择实例
  const selectedInstance = instances[0]; // 实际应用中使用 UI 选择

  try {
    // 应用会自动在选中的实例上注册
    const userInfo = await authClient.mastodon.signIn(selectedInstance.domain);
    console.log(`登录 ${selectedInstance.name} 成功:`, userInfo);
  } catch (error) {
    console.error(`登录 ${selectedInstance.name} 失败:`, error);
  }
}

/**
 * 刷新令牌示例
 */
async function refreshTokenExample(refreshToken: string, domain: string) {
  try {
    const newToken = await authClient.mastodon.refreshToken(refreshToken, domain);
    console.log("新令牌:", newToken);
  } catch (error) {
    console.error("刷新失败:", error);
  }
}

/**
 * 撤销令牌示例
 */
async function revokeTokenExample(token: string, domain: string) {
  try {
    const result = await authClient.mastodon.revokeToken(token, domain);
    console.log("撤销结果:", result);
  } catch (error) {
    console.error("撤销失败:", error);
  }
}

// 导出类型
export type AuthClient = typeof authClient;
