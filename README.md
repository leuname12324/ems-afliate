# EMS Afliate

Cole o link de afiliado (Shopee ou Mercado Livre), receba um **super prompt** e crie vídeos no Google Flow. Gratuito por enquanto, sem pagamento.

## Páginas
- `index.html`: landing page
- `app.html`: a ferramenta (link → super prompt, produtos, passo a passo, meta de 5 posts por dia, lojinha, backup)
- `loja.html`: lojinha pública (os dados vão dentro do link; gerada em "Sua lojinha")
- `guias.html`: passo a passo, como vender mais e como evitar bloqueio
- `ems.js` / `app.css`: lógica e estilo compartilhados

## Como funciona
Site estático, sem servidor e sem build. Abra `index.html` ou publique a pasta (GitHub Pages, Netlify, Vercel…).
Os dados de cada usuário ficam no `localStorage` do navegador, ligados ao e-mail digitado (sem senha). Há exportar/importar backup em `app.html`.
