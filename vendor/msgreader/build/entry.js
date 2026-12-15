// 瀏覽器端解析 Outlook .msg：用 @kenjiuno/msgreader 讀欄位與附件，
// 只有 RTF 內文時用 decompressrtf 解壓，再用 rtf-stream-parser 取出內嵌的 HTML／文字。
import MsgReader from '@kenjiuno/msgreader';
import { decompressRTF } from '@kenjiuno/decompressrtf';
import { deEncapsulateSync } from 'rtf-stream-parser';

// Windows 代碼頁 → 瀏覽器 TextDecoder 名稱。
const CODEPAGES = { 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 20936: 'gb2312', 50220: 'iso-2022-jp', 51932: 'euc-jp', 54936: 'gb18030', 65001: 'utf-8', 1200: 'utf-16le', 20127: 'us-ascii', 28591: 'iso-8859-1' };
const cpName = cp => CODEPAGES[cp] || (cp >= 874 && cp <= 1258 ? 'windows-' + cp : '');

const decode = (buf, enc) => {
  const m = String(enc || '').toLowerCase().match(/^(?:cp|windows-?)?(\d+)$/);
  const name = m ? cpName(+m[1]) || 'windows-1252' : enc;
  try { return new TextDecoder(name).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
};

function rtfBody(compressed) {
  try {
    const rtf = Buffer.from(decompressRTF(Array.from(compressed)));
    const out = deEncapsulateSync(rtf, { decode, mode: 'either', warn: () => {} });
    return out.mode === 'html' ? { html: String(out.text) } : { text: String(out.text) };
  } catch { return {}; }
}

export function parseMsg(arrayBuffer) {
  let reader = new MsgReader(arrayBuffer);
  let d = reader.getFileData();
  if (d.error) throw new Error('不是有效的 Outlook 郵件檔（.msg）');
  // 非 Unicode 的舊郵件（例如日文、簡體、繁體 Big5）要用郵件自己的代碼頁重讀，否則文字會變亂碼。
  const cp = d.messageCodepage || d.internetCodepage;
  if (cp && cp !== 65001 && cp !== 1200 && cp !== 1252) {
    try { const again = new MsgReader(arrayBuffer); again.parserConfig = { ansiEncoding: String(cp) }; const d2 = again.getFileData(); if (!d2.error) { reader = again; d = d2; } } catch {}
  }
  let html = d.bodyHtml || (d.html ? decode(d.html, cpName(d.internetCodepage) || 'utf-8') : '');
  let text = d.body || '';
  if (!html && d.compressedRtf) { const r = rtfBody(d.compressedRtf); html = r.html || ''; if (!text) text = r.text || ''; }
  const person = r => ({ name: r.name || '', email: r.smtpAddress || r.email || '' });
  const recipients = (d.recipients || []).map(r => ({ ...person(r), type: r.recipType || 'to' }));
  const attachments = (d.attachments || []).map((a, index) => ({
    index, name: a.fileName || a.fileNameShort || (a.innerMsgContent ? (a.name || '郵件') + '.msg' : '附件'),
    size: a.contentLength || 0, contentId: (a.pidContentId || '').replace(/^<|>$/g, ''),
    mime: a.attachMimeTag || '', hidden: !!a.attachmentHidden, isMsg: !!a.innerMsgContent, raw: a,
  }));
  return {
    subject: d.subject || '',
    from: { name: d.senderName || '', email: d.senderSmtpAddress || d.senderEmail || d.creatorSMTPAddress || '' },
    to: recipients.filter(r => r.type === 'to'), cc: recipients.filter(r => r.type === 'cc'), bcc: recipients.filter(r => r.type === 'bcc'),
    date: d.clientSubmitTime || d.messageDeliveryTime || d.creationTime || '',
    html, text, attachments,
    // 讀出附件內容；內含郵件會組回一個 .msg 檔。
    attachment(index) {
      const a = attachments[index]; if (!a) return null;
      const got = reader.getAttachment(a.raw);
      let name = got.fileName || a.name;
      if (a.isMsg && !/\.msg$/i.test(name)) name += '.msg';
      return { name, bytes: got.content };
    },
  };
}
