export const escapeEmail = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

const cream = { masthead: '#fae8c9', paper: '#fff7e9', ink: '#45221f', accent: '#8e1531', logo: 'cremoo-logo-fundo-creme.png' };
const blush = { masthead: '#f6d0cd', paper: '#fff2ef', ink: '#481b26', accent: '#a5143b', logo: 'cremoo-logo-fundo-creme.png' };
const red = { masthead: '#ad1236', paper: '#a81134', ink: '#fff5e3', accent: '#fff5e3', logo: 'cremoo-logo-fundo-vermelho.png', dark: true };
const cocoa = { masthead: '#581328', paper: '#501429', ink: '#fff3e2', accent: '#fff3e2', logo: 'cremoo-logo-fundo-vermelho.png', dark: true };

const imagery = {
  cremoo: 'Logo CREMOO e embalagens da marca com sorvete, milkshake e pote',
  morango: 'Logo CREMOO e sorvete de morango com morangos frescos',
  chocolate: 'Logo CREMOO e sorvete de chocolate com calda e raspas',
  trio: 'Logo CREMOO e trio de casquinhas com sorvetes coloridos',
  duo: 'Logo CREMOO e dois copos de sorvete de morango e chocolate'
};

const themes = {
  welcome: { palette: cream, image: 'cremoo', photoFirst: true },
  second: { palette: blush, image: 'duo' },
  favorite: { palette: cocoa, image: 'chocolate', photoFirst: true },
  routine: { palette: red, image: 'morango' },
  explore: { palette: cream, image: 'trio', photoFirst: true },
  loyal: { palette: red, image: 'duo', photoFirst: true },
  missing: { palette: blush, image: 'morango', photoFirst: true },
  winback: { palette: cream, image: 'trio' }
};

const bodyFont = "'DM Sans','Trebuchet MS',Arial,sans-serif";
const displayFont = "Fraunces,Georgia,'Times New Roman',serif";

export function campaignLayout(id, { title, label, greeting, descriptions, button, catalog, preferences, origin, unsubscribe }) {
  const { palette, image, photoFirst } = themes[id];
  const { masthead, paper, ink, accent, logo, dark } = palette;
  const artwork = escapeEmail(new URL('/art/emails/' + image + '.jpg', origin));
  const brand = escapeEmail(new URL('/art/' + logo, origin));
  const headline = `<tr><td class="inset" bgcolor="${paper}" style="padding:34px 44px 31px;color:${ink}">
    <p class="copy" style="margin:0 0 10px;font:700 13px/1.45 ${bodyFont};letter-spacing:1.7px;text-transform:uppercase;color:${accent}">${escapeEmail(label)}</p>
    <h1 class="display" style="margin:0;font:700 48px/1.03 ${displayFont};letter-spacing:-1.3px;color:${ink}">${escapeEmail(title)}</h1>
  </td></tr>`;
  const photo = `<tr><td bgcolor="${masthead}"><img src="${artwork}" width="600" alt="${imagery[image]}" style="display:block;width:100%;max-width:600px;height:auto;border:0"></td></tr>`;
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
  <title>${escapeEmail(title)} · CREMOO</title>
  <!--[if !mso]><!--><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;700&family=Fraunces:opsz,wght@9..144,700&display=swap"><!--<![endif]-->
  <!--[if mso]><style>.display{font-family:Georgia,serif!important}.copy{font-family:Arial,sans-serif!important}</style><![endif]-->
  <style>@media only screen and (max-width:520px){.inset{padding:25px 22px!important}.display{font-size:36px!important;letter-spacing:-.65px!important}.edge{padding:0!important}}</style>
</head>
<body class="copy" style="margin:0;padding:0;background:#efe2d4;color:#381d19;font-family:${bodyFont}">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;color:transparent;opacity:0">${escapeEmail(descriptions[0])}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#efe2d4">
<tr><td class="edge" align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="600" cellspacing="0" cellpadding="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px">
  <tr><td bgcolor="${masthead}" align="center" style="padding:19px 20px;border-bottom:1px solid ${dark ? '#d78b85' : '#dfc2a7'}"><img src="${brand}" width="145" alt="CREMOO" style="display:block;width:145px;height:auto;border:0;color:${ink}"></td></tr>
  ${photoFirst ? photo + headline : headline + photo}
  <tr><td class="inset copy" bgcolor="#fffaf2" style="padding:32px 44px 37px;color:#412923;font:400 17px/1.58 ${bodyFont}">
    <p style="margin:0 0 10px;color:#8e1531;font-weight:700">${escapeEmail(greeting)}</p>
    ${descriptions.map(line => `<p style="margin:0 0 12px">${escapeEmail(line)}</p>`).join('')}
    <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-top:20px"><tr>
      <td align="center" bgcolor="#a51035" style="border-radius:30px;mso-padding-alt:13px 24px">
        <a class="copy" href="${escapeEmail(catalog)}" style="display:inline-block;border-radius:30px;padding:13px 24px;color:#fff7ea;text-decoration:none;font:700 16px/1.4 ${bodyFont}">${escapeEmail(button)} &nbsp;&#8594;</a>
      </td>
    </tr></table>
  </td></tr>
  <tr><td class="inset copy" align="center" bgcolor="#f4e5d8" style="padding:21px 36px;border-top:1px solid #e4cabc;color:#643f35;font:400 13px/1.5 ${bodyFont}">
    <strong>CREMOO Sorvetes</strong><br><a href="${escapeEmail(preferences)}" style="color:#8e1531;text-decoration:underline">Preferências de e-mail</a>
    ${unsubscribe ? ' · <a href="' + escapeEmail(unsubscribe) + '" style="color:#8e1531;text-decoration:underline">Descadastrar</a>' : ''}
  </td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`;
}
