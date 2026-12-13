// Local SVG paths from @lobehub/icons-static-svg 1.107.0 (MIT).
import icons from "./provider-icons.json";
window.providerIcons = icons;
import MarkdownIt from "markdown-it";
import hl from "highlight.js/lib/common";
const md = new MarkdownIt({
  html: false,
  linkify: false,
  highlight(code, lang) {
    if (!lang || !hl.getLanguage(lang) || code.length > 30000) return "";
    return hl.highlight(code, { language: lang, ignoreIllegals: true }).value;
  },
}).disable(["link", "image", "autolink"]);
window.renderMarkdown = (text) => md.render(text);
