/**
 * 域名解析：从 URL 取出主机名，并按「公共后缀 + 1」算出可注册域名。
 *
 * 为了保持零依赖，这里内置了一份常见多段公共后缀表（约 200 条），
 * 而不是完整 PSL。表外后缀回退为「最后两段」。
 */

const BASE_SUFFIXES = [
  // 英国 / 爱尔兰
  "ac.uk", "co.uk", "gov.uk", "ltd.uk", "me.uk", "net.uk", "nhs.uk", "org.uk", "plc.uk", "police.uk", "sch.uk",
  // 中国
  "com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn", "ac.cn", "mil.cn",
  "com.hk", "net.hk", "org.hk", "gov.hk", "edu.hk", "idv.hk",
  "com.tw", "net.tw", "org.tw", "gov.tw", "edu.tw", "idv.tw",
  "com.mo", "net.mo", "org.mo", "gov.mo", "edu.mo",
  // 东南亚
  "com.sg", "net.sg", "org.sg", "gov.sg", "edu.sg", "per.sg",
  "com.my", "net.my", "org.my", "gov.my", "edu.my",
  "com.ph", "net.ph", "org.ph", "gov.ph", "edu.ph",
  "com.vn", "net.vn", "org.vn", "gov.vn", "edu.vn",
  "co.th", "in.th", "ac.th", "go.th", "or.th", "net.th",
  "co.id", "or.id", "ac.id", "go.id", "web.id", "net.id", "sch.id",
  // 东亚
  "com.tr", "net.tr", "org.tr", "gov.tr", "edu.tr", "av.tr", "biz.tr", "info.tr",
  "co.jp", "ne.jp", "or.jp", "ac.jp", "go.jp", "gr.jp", "ed.jp", "lg.jp",
  "com.kr", "net.kr", "org.kr", "co.kr", "ac.kr", "go.kr", "re.kr", "or.kr",
  // 大洋洲
  "com.au", "net.au", "org.au", "edu.au", "gov.au", "asn.au", "id.au", "csiro.au",
  "co.nz", "net.nz", "org.nz", "govt.nz", "ac.nz", "geek.nz", "school.nz",
  // 非洲
  "co.za", "org.za", "net.za", "gov.za", "ac.za", "web.za",
  // 拉美
  "com.br", "net.br", "org.br", "gov.br", "edu.br", "art.br", "blog.br",
  "com.mx", "net.mx", "org.mx", "gob.mx", "edu.mx",
  "com.ar", "net.ar", "org.ar", "gov.ar", "edu.ar",
  "com.co", "net.co", "org.co", "gov.co", "edu.co",
  "com.pe", "com.ve", "com.ec", "com.uy", "com.py", "com.bo",
  "com.do", "com.gt", "com.sv", "com.hn", "com.ni", "com.pa",
  // 中东 / 南亚
  "co.il", "org.il", "net.il", "ac.il", "gov.il", "muni.il",
  "co.in", "net.in", "org.in", "firm.in", "gen.in", "ind.in", "ac.in", "edu.in", "gov.in", "res.in",
  "com.sa", "com.eg", "com.qa", "com.kw", "com.bh", "com.om", "com.jo", "com.lb",
  "co.ae", "net.ae", "org.ae", "ac.ae", "gov.ae",
  "com.pk", "com.bd", "com.np", "com.lk",
  // 欧洲其他
  "com.ua", "co.ua", "net.ua", "org.ua", "gov.ua", "edu.ua",
  "com.ru", "net.ru", "org.ru", "msk.ru", "spb.ru",
  "com.pl", "net.pl", "org.pl", "gov.pl", "edu.pl",
  "com.pt", "com.gr", "com.cy", "com.mt", "com.ro", "com.hr",
  "com.lt", "com.lv", "com.ee", "com.by", "com.kz", "com.uz", "com.ge", "com.az",
  "co.at", "or.at", "ac.at", "gv.at",
  // 常见平台（按子域划分站点）
  "github.io", "gitlab.io", "gitee.io",
  "netlify.app", "vercel.app", "pages.dev", "workers.dev",
  "web.app", "firebaseapp.com", "herokuapp.com",
  "azurewebsites.net", "appspot.com", "cloudfunctions.net",
  "run.app", "deno.dev", "fly.dev", "onrender.com", "up.railway.app",
  "glitch.me", "repl.co", "github.dev", "codesandbox.io", "stackblitz.io",
  "blogspot.com", "wordpress.com", "tumblr.com", "notion.site", "substack.com",
];

const suffixCache = new Map();

function suffixSet(extraSuffixes) {
  const key = extraSuffixes.join("|");
  let set = suffixCache.get(key);
  if (!set) {
    set = new Set(BASE_SUFFIXES);
    for (const suffix of extraSuffixes) {
      const clean = String(suffix).toLowerCase().replace(/^\.+|\.+$/g, "");
      if (clean) set.add(clean);
    }
    suffixCache.set(key, set);
  }
  return set;
}

export function isIpAddress(host) {
  if (!host) return false;
  if (host.includes(":")) return true;
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

/** 从 http(s) URL 取出小写主机名；其它协议返回 null。 */
export function hostFromUrl(url) {
  if (!url) return null;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  return host || null;
}

/** 取出可注册域名（eTLD+1），例如 live.bilibili.com → bilibili.com */
export function registrableDomain(host, extraSuffixes = []) {
  if (!host) return "";
  const normalized = String(host).toLowerCase().replace(/\.$/, "");
  if (!normalized) return "";
  if (isIpAddress(normalized)) return normalized;

  const labels = normalized.split(".").filter(Boolean);
  if (labels.length <= 2) return labels.join(".");

  const set = suffixSet(extraSuffixes);
  const maxDepth = Math.min(5, labels.length - 1);
  for (let depth = maxDepth; depth >= 2; depth--) {
    if (set.has(labels.slice(-depth).join("."))) {
      return labels.slice(-(depth + 1)).join(".");
    }
  }
  return labels.slice(-2).join(".");
}

export { BASE_SUFFIXES };
