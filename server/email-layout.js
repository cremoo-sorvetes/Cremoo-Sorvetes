export const escapeEmail = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

import { brandLogo } from '../src/brand.js';

const cream = { masthead: '#f6e6e0', paper: '#fff7fa', ink: '#33123e', accent: '#6a2cb3' };
const blush = { masthead: '#f4d5eb', paper: '#f9eef4', ink: '#33123e', accent: '#501e87' };
const berry = { masthead: '#3b0d5b', paper: '#6a2cb3', ink: '#fff7fa', accent: '#fff7fa', dark: true };
const plum = { masthead: '#3b0d5b', paper: '#3b0d5b', ink: '#f6e6e0', accent: '#f4bde6', dark: true };

const imagery = {
  mooberry: 'Sorvete de frutas vermelhas e milkshake MooBerry',
  morango: 'Sundae MooBerry com calda de morango',
  chocolate: 'Logo MooBerry e sorvete de chocolate com calda e raspas',
  trio: 'Trio de casquinhas de baunilha, chocolate e mista',
  duo: 'Dois copos MooBerry com sorvete, chocolate e cookies'
};

const themes = {
  welcome: { palette: cream, image: 'mooberry', photoFirst: true },
  second: { palette: blush, image: 'duo' },
  favorite: { palette: plum, image: 'chocolate', photoFirst: true },
  routine: { palette: berry, image: 'morango' },
  explore: { palette: cream, image: 'trio', photoFirst: true },
  loyal: { palette: berry, image: 'duo', photoFirst: true },
  missing: { palette: blush, image: 'morango', photoFirst: true },
  winback: { palette: cream, image: 'trio' }
};

const bodyFont = "'Montserrat','Trebuchet MS',Arial,sans-serif";
const displayFont = "'Baloo 2',Georgia,'Times New Roman',serif";

export function campaignLayout(id, { title, label, greeting, descriptions, button, catalog, preferences, origin, unsubscribe }) {
  const { palette, image, photoFirst } = themes[id];
  const { masthead, paper, ink, accent, dark } = palette;
  const artwork = escapeEmail(new URL('/art/emails/' + image + '.jpg', origin));
  const brand = escapeEmail(new URL(brandLogo, origin));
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
  <title>${escapeEmail(title)} · MooBerry</title>
  <!--[if !mso]><!--><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;700&family=Baloo+2:wght@700&display=swap"><!--<![endif]-->
  <!--[if mso]><style>.display{font-family:Georgia,serif!important}.copy{font-family:Arial,sans-serif!important}</style><![endif]-->
  <style>@media only screen and (max-width:520px){.inset{padding:25px 22px!important}.display{font-size:36px!important;letter-spacing:-.65px!important}.edge{padding:0!important}}</style>
</head>
<body class="copy" style="margin:0;padding:0;background:#ead9e8;color:#371f3f;font-family:${bodyFont}">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;color:transparent;opacity:0">${escapeEmail(descriptions[0])}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#ead9e8">
<tr><td class="edge" align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="600" cellspacing="0" cellpadding="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px">
  <tr><td bgcolor="${masthead}" align="center" style="padding:19px 20px;border-bottom:1px solid ${dark ? '#c894c0' : '#d5b1d0'}"><img src="${brand}" width="145" alt="MooBerry" style="display:block;width:145px;height:auto;border:0;color:${ink}"></td></tr>
  ${photoFirst ? photo + headline : headline + photo}
  <tr><td class="inset copy" bgcolor="#fff7fa" style="padding:32px 44px 37px;color:#402947;font:400 17px/1.58 ${bodyFont}">
    <p style="margin:0 0 10px;color:#781c87;font-weight:700">${escapeEmail(greeting)}</p>
    ${descriptions.map(line => `<p style="margin:0 0 12px">${escapeEmail(line)}</p>`).join('')}
    <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-top:20px"><tr>
      <td align="center" bgcolor="#861f96" style="border-radius:30px;mso-padding-alt:13px 24px">
        <a class="copy" href="${escapeEmail(catalog)}" style="display:inline-block;border-radius:30px;padding:13px 24px;color:#faeff9;text-decoration:none;font:700 16px/1.4 ${bodyFont}">${escapeEmail(button)} &nbsp;&#8594;</a>
      </td>
    </tr></table>
  </td></tr>
  <tr><td class="inset copy" align="center" bgcolor="#efddec" style="padding:21px 36px;border-top:1px solid #ddc3d9;color:#573861;font:400 13px/1.5 ${bodyFont}">
    <strong>MooBerry Sorvetes</strong><br><a href="${escapeEmail(preferences)}" style="color:#781c87;text-decoration:underline">Preferências de e-mail</a>
    ${unsubscribe ? ' · <a href="' + escapeEmail(unsubscribe) + '" style="color:#781c87;text-decoration:underline">Descadastrar</a>' : ''}
  </td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`;
}
