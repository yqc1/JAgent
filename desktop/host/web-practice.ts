import type { PageKind } from '../shared/web-employee'

// Served only from a memory-only session for the reserved .invalid practice addresses.
export function practicePage(kind: PageKind) {
  const from = kind === 'source'
  const content = from
    ? `
 <h1>今日订单</h1>
 <p>订单中心 · 4 条示例记录</p>
 <table><thead><tr><th>订单编号</th><th>客户名称</th><th>来源渠道</th><th>跟进事项</th><th>当前状态</th></tr></thead>
 <tbody>
 <tr><td>SO-0101</td><td>春山书店</td><td>展会</td><td>周五前确认到货时间</td><td>待确认</td></tr>
 <tr><td>SO-0102</td><td>青屿咖啡</td><td>门店</td><td>周二回访样品反馈</td><td>待回访</td></tr>
 <tr><td>SO-0103</td><td>白露商贸</td><td>官网</td><td>周三前核对收货地址</td><td>待确认</td></tr>
 <tr><td>SO-0104</td><td>北岸文创</td><td>展会</td><td>下周一回访门店</td><td>待回访</td></tr>
 </tbody></table>
 `
    : `
 <h1>新建客户跟进</h1>
 <p>客户中心 · 未提交草稿</p>
 <form>
 <label for="customer">客户名称</label>
 <input type="text" id="customer" autocomplete="off">
 <label for="source">来源渠道</label>
 <select id="source"><option value="">请选择</option><option>门店</option><option>展会</option><option>官网</option></select>
 <label for="note">跟进备注</label>
 <textarea id="note" rows="4"></textarea>
 <button type="reset">清空练习内容</button><button type="button" disabled>提交已禁用</button>
 </form>
 `
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>业务练习</title>
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
 <style>
 *{box-sizing:border-box}body{margin:0;color:#25273a;background:#f6f7fb;font:14px/1.55 system-ui,'Microsoft YaHei',sans-serif}
 header{padding:17px 26px;background:#fff;border-bottom:1px solid #e5e5f1;color:#5743ac;font-weight:600}
 main{max-width:890px;margin:6vh auto;padding:0 26px}section{border:1px solid #e5e6ed;background:white;padding:26px;border-radius:20px}
 h1{margin:0;font-size:23px}p{color:#696d80;margin:5px 0 22px}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:15px 9px;border-bottom:1px solid #ebebf4}th{font-weight:550;color:#646b81;background:#f6f7fb}
 label{display:block;margin:17px 0 6px}input,select,textarea{display:block;width:100%;border:1px solid #dcdfe9;border-radius:9px;padding:10px;font:inherit;background:#f8f9fc}
 button{margin:20px 12px 0 0;padding:9px 18px;font:inherit;background:#eeeaff;color:#5f43c2;border:0;border-radius:10px}
 button:disabled{background:#eff1f6;color:#777f97}
 </style></head><body><header>JAgent　/　离线练习系统</header><main><section>${content}</section><p>本页仅用于练习，不保存或提交任何业务数据。</p></main></body></html>`
}
