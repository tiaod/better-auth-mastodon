// 导出服务器插件
export { mastodonPlugin, type MastodonPluginOptions } from "./mastodon-plugin/index.js";

// 导出客户端插件
export {
  mastodonClientPlugin,
  type MastodonUserInfo,
  type AuthorizeResponse,
  type CallbackResponse,
} from "./mastodon-plugin/client.js";
