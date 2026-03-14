/**
 * Better Auth 服务器配置示例
 *
 * 展示如何在服务器端配置 Mastodon 插件（支持应用自动注册）
 */

import { betterAuth } from "better-auth";
import { mastodonPlugin } from "../src/mastodon-plugin/index.js";

/**
 * 配置 Better Auth
 */
export const auth = betterAuth({
  // 数据库配置
  database: {
    // 你的数据库配置
    provider: "sqlite", // 或其他数据库
    url: "./db.sqlite",
  },

  // 社交登录配置
  socialProviders: {
    // 其他社交登录提供商...
  },

  // 插件配置
  plugins: [
    // Mastodon 插件 - 支持应用自动注册
    mastodonPlugin({
      // 应用名称（注册时使用）
      appName: "My Awesome App",
      // 应用网站（可选）
      appWebsite: "https://myapp.com",
      // 回调 URL
      redirectUri: "http://localhost:3000/api/auth/mastodon/callback",
      // 请求的权限范围
      scope: "read write follow",
      // 是否使用数据库保存应用信息（默认 true）
      useDatabase: true,
    }),
  ],
});

export type Auth = typeof auth;
