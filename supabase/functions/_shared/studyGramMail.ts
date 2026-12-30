import { book, mark } from './mailArt.ts';

const logoId = 'studygram-mark@studdybuddyapp.com';
const bookId = 'studygram-book@studdybuddyapp.com';

function image(cid: string, content: string) {
  return {
    cid, content, encoding: 'base64', contentType: 'image/png',
    contentDisposition: 'inline' as const,
    filename: false as const,
  };
}

// All fields are plain text. Only app-owned destinations are supported.
const actions = {
  open: ['Open StudyGram', 'https://studdybuddyapp.com/'],
  help: ['Visit help', 'https://studdybuddyapp.com/help'],
  signin: ['Sign in', 'https://studdybuddyapp.com/auth'],
} as const;

type Message = {
  subject: string;
  headline: [string, string];
  preview: string;
  intro: string;
  detail: string;
  footer: [string, string];
} & ({ code: string; action?: never } | { code?: never; action?: keyof typeof actions });

function escape(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function studyGramMail(message: Message) {
  const code = message.code ?? '';
  if (message.code !== undefined && (typeof message.code !== 'string' || !/^[0-9]{6,10}$/.test(code))) {
    throw Error('Invalid mail parameters');
  }
  if (!message.subject.trim() || /[\r\n]/.test(message.subject) || (code && message.action)) {
    throw Error('Invalid mail parameters');
  }
  const link = message.action && Object.hasOwn(actions,message.action) ? actions[message.action] : null;
  const text = [message.intro, '', ...(code ? [code, ''] : []),
    ...(link ? [link.join(' '), ''] : []), message.detail, '', ...message.footer].join('\n');
  const intro = escape(message.intro);
  const safety = escape(message.detail);
  const notice = escape(message.footer[1]);
  const size = code.length > 8 ? 32 : 40;
  const tracking = code.length > 8 ? 3 : 5;
  const html = `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<meta name="format-detection" content="telephone=no,address=no,date=no,email=no">
<title>${escape(message.subject)}</title>
<style>
  :root{color-scheme:light dark;supported-color-schemes:light dark}
  table,td{mso-table-lspace:0pt;mso-table-rspace:0pt}
  a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}
  @media only screen and (min-width:521px) {
    .wrap{padding:36px 16px!important}
    .head{padding:29px 22px 23px 34px!important}
    .content{padding:29px 34px 31px!important}
    .title{font-size:41px!important;line-height:43px!important;letter-spacing:-2px!important}
    .hero{width:44%!important}
    .digits{font-size:${size}px!important;letter-spacing:${tracking}px!important}
  }
  @media only screen and (max-width:520px) {
    .wrap{padding:16px 10px!important}
    .head{padding:22px 18px 18px 22px!important}
    .content{padding:23px 22px 25px!important}
    .title{font-size:30px!important;line-height:33px!important;letter-spacing:-1.3px!important}
    .hero{width:40%!important}
    .digits{font-size:${code.length > 8 ? 25 : 31}px!important;letter-spacing:${code.length > 8 ? 2 : 3}px!important}
  }
  @media only screen and (max-width:350px) {
    .head{padding:20px 12px 18px 18px!important}
    .content{padding:20px 16px!important}
    .title{font-size:26px!important;line-height:29px!important}
    .digits{font-size:24px!important;letter-spacing:1px!important}
  }
  @media (prefers-color-scheme:dark) {
    .back{background:#100f1c!important}
    .card{background:#1d1c2e!important;border-color:#393653!important}
    .head{background:#30294f!important;background-image:linear-gradient(110deg,#282440,#44366e)!important}
    .ink{color:#faf8ff!important}
    .purple{color:#c2adff!important}
    .copy{color:#dedbef!important}
    .soft{color:#c4bfd9!important}
    .codebox{background:#2b2546!important;border-color:#514570!important}
    .digits{color:#ecdeff!important}
    .rule{border-color:#3d3951!important}
  }
</style>
</head>
<body class="back" style="margin:0;padding:0;background:#f3f2fa;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%">
<div style="display:none;visibility:hidden;opacity:0;height:0;width:0;max-height:0;overflow:hidden;mso-hide:all">${escape(message.preview)}${'&#8204;&nbsp;'.repeat(45)}</div>
<table role="presentation" class="back" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f3f2fa">
<tr><td align="center" valign="top" class="wrap" style="padding:18px 10px">
<!--[if mso]><table role="presentation" width="520" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" class="card" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#ffffff" style="max-width:520px;border:1px solid #e4e0f3;border-radius:25px;border-spacing:0;background:#ffffff;box-shadow:0 9px 30px rgba(45,30,92,.06);font-family:Arial,Helvetica,sans-serif;text-align:left">
<tr><td class="head" bgcolor="#e9e2ff" style="padding:22px 14px 18px 19px;border-radius:24px 24px 0 0;background-color:#e9e2ff;background-image:linear-gradient(110deg,#f0ebff,#d6c9ff)">
  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
  <tr><td colspan="2">
    <table role="presentation" border="0" cellspacing="0" cellpadding="0"><tr>
      <td width="40" valign="middle"><img width="32" height="32" src="cid:${logoId}" alt="" style="display:block;width:32px;height:32px;border:0;border-radius:9px"></td>
      <td class="ink" valign="middle" style="font:bold 19px/24px Arial,Helvetica,sans-serif;letter-spacing:-.7px;color:#1c1a36">StudyGram</td>
    </tr></table>
  </td></tr>
  <tr><td valign="middle" style="padding-top:14px">
    <h1 class="ink title" style="font:bold 28px/31px Arial,Helvetica,sans-serif;letter-spacing:-1px;margin:0;color:#1c1a36">${escape(message.headline[0])}<br><span class="purple" style="color:#5b37c6">${escape(message.headline[1])}</span></h1>
  </td>
  <td class="hero" width="40%" align="right" valign="middle" style="padding-top:7px">
    <img width="198" src="cid:${bookId}" alt="" style="display:block;border:0;width:100%;max-width:198px;height:auto">
  </td></tr>
  </table>
</td></tr>
<tr><td class="content" style="padding:22px 18px 24px">
  <p class="copy" style="font:16px/24px Arial,Helvetica,sans-serif;margin:0;color:#413f59">${intro}</p>
  <table role="presentation" border="0" cellspacing="0" cellpadding="0" width="100%">
  <tr><td height="20" style="height:20px;font-size:0;line-height:0">&nbsp;</td></tr>
  ${code ? `<tr><td align="center" bgcolor="#f5f2ff" class="codebox" style="padding:19px 4px 18px;border:1px solid #dcd3ff;border-radius:16px;background:#f5f2ff">
    <p class="purple" style="font:bold 11px/17px Arial,Helvetica,sans-serif;letter-spacing:1.7px;text-transform:uppercase;color:#6242b4;margin:0 0 5px">One-time code</p>
    <div dir="ltr" class="digits" style="font:bold ${code.length > 8 ? 25 : 30}px/1.2 'Courier New',Courier,monospace;letter-spacing:2px;color:#392085;white-space:nowrap;user-select:all;-webkit-user-select:all">${code}</div>
  </td></tr>` : link ? `<tr><td align="center" style="padding:4px 0 8px">
    <a href="${link[1]}" style="display:inline-block;background:#5938c6;color:white;font:bold 16px/24px Arial,Helvetica,sans-serif;text-decoration:none;padding:12px 27px;border-radius:14px">${link[0]}</a>
  </td></tr>` : ''}
  ${code || link ? `<tr><td height="19" style="height:19px;font-size:0;line-height:0">&nbsp;</td></tr>` : ''}
  </table>
  <p class="copy" style="font:15px/23px Arial,Helvetica,sans-serif;color:#494660;margin:0 0 23px">${safety}</p>
  <div class="rule" style="border-top:1px solid #e9e6f2;padding-top:20px">
    <p class="ink" style="font:bold 14px/21px Arial,Helvetica,sans-serif;color:#28243f;margin:0 0 4px">${escape(message.footer[0])}</p>
    <p class="soft" style="font:14px/21px Arial,Helvetica,sans-serif;color:#625e76;margin:0">${notice}</p>
  </div>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;
  return { subject: message.subject, text, html, attachments: [image(logoId, mark), image(bookId, book)] };
}
