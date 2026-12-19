// 网页里点到的 http:// 链接、地址栏打的 http:// 网址, 先试 https:// (像 Brave、Chrome 的「升级到 HTTPS」)。
// https 打不开、或者网站自己从 https 跳回 http, 就退回 http, 这次打开程序期间这个网站一直用 http。
// 本机、内网、.onion、带端口的不试。

// 这些网站的 https 是坏的, 直接用 http: 抄自 Brave 的名单 github.com/brave/adblock-lists 的 brave-lists/https-upgrade-exceptions-list.txt (2026-12-18)。
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
// If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
const EXCEPTIONS = new Set(['broken-https.arthuredelstein.net', 'columbia.edu', 'www.columbia.edu', 'moonlander.seb.ly', 'randomwalker.info', 'speedhunters.com', 'shakespeare.mit.edu', 'shiksha.iiit.ac.in', 'ocsp.entrust.net', 'onereceipt.com', '360doc.com', 'aralego.com', 'cri.cn', 'frontwing.jp', 'chatwork.com', 'vger.kernel.org', 'fisglobal.com', 'fonts.net', 'ilive.cn', 'iponweb.net', 'jia.com', 'kxcdn.com', 'miguvideo.com', 'nysed.gov', 'oldrrb.bid', 'otenet.gr', 'wakwak.com', '24imedia.tv', '51sole.com', '51zxw.net', '78dm.net', '7m.com.cn', 'accesstrade.net', 'adwolf.ru', 'adx1.com', 'allautoparts.ru', 'anvisa.gov.br', 'aosikazy12.com', 'asminternational.org', 'azag.gov', 'belga.be', 'bluecentral.com', '2020census.gov', 'bportugal.pt', 'bsonetwork.net', 'buct.edu.cn', 'cauly.co.kr', 'cfw.cn', 'chd.edu.cn', 'chinesetest.cn', 'ciktel.com', 'clip-studio.com', 'cloud-links.net', 'e-himart.co.kr', 'ebay.us', 'echoes.net', 'euronet.nl', 'exim.gov', 'eyny.com', 'foragentsonly.com', 'foshan.gov.cn', 'fuw.edu.pl', 'fxmconnect.com', 'genki365.net', 'globalnoticias.pt', 'hentasis1.top', 'hmlan.com', 'hokkoku.co.jp', 'hostsila.com', 'hsw.cn', 'iai-system.com', 'idrottonline.se', 'iinet.com', 'infd.edu.ar', 'infralab.net', 'iso.com', 'israelpost.co.il', 'itsweb.com.br', 'k12-company.ru', 'kinghost.net', 'leadhit.io', 'lindsey.edu', 'loyalsys.io', 'lsuc.on.ca', 'lvmama.com', 'lyricstraining.com', 'magichue.net', 'mnet.bg', 'msftconnecttest.com', 'nexylan.net', 'ngui.cc', 'slither.io', 'nordkapp.net', 'oaed.gr', 'ocado.com', 'octopuspop.com', 'pagehost.ru', 'pccw.com', 'plus.com', 'pocoo.org', 'purechatcdn.com', 'r1servers.com', 'railsoft.ru', 'rdns.live', 'regtorg.ru', 'royalparks.org.uk', 'ruthschris.com', 'saiin.net', 'savit.de', 'sciener.cn', 'satview.bom.gov.au', 'searchers.co.kr', 'secondstreetapp.com', 'senai.br', 'sprts.ru', 'supermap.com', 'szse.cn', 'univ-grenoble-alpes.fr', 'anicobin.ldblog.jp', 'vfrflight.net', 'mitm.it']);

const LOCAL = /(^|\.)(localhost|local|lan|home\.arpa|internal|onion|test|example|invalid)$/i;

function createUpgrader() {
  const plain = new Set(); // 试过 https 不行的网站

  // 要试 https 就给 https 的网址, 不试给 null
  function upgrade(url) {
    let u;
    try {
      u = new URL(url);
    } catch {
      return null;
    }
    if (u.protocol !== 'http:' || u.port) return null;
    const host = u.hostname.toLowerCase();
    if (!host.includes('.') || /^[\d.]+$/.test(host) || host.startsWith('[') || LOCAL.test(host)) return null;
    if (EXCEPTIONS.has(host) || plain.has(host)) return null;
    u.protocol = 'https:';
    return u.href;
  }

  return {
    upgrade,
    fellBack: (host) => plain.add(String(host).toLowerCase()), // 这个网站用 http
    usesHttp: (host) => plain.has(String(host).toLowerCase()),
  };
}

module.exports = { createUpgrader };
