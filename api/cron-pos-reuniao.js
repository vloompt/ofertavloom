// De hora a hora: página do «Não pediu proposta» aberta há mais de 24 horas sem escolha
// conta como lead bom e a recuperação arranca, para ninguém ficar esquecido.
const loja = require('./_blob.js');
const pr = require('./_posreuniao.js');
const PRAZO = 24 * 60 * 60 * 1000;

module.exports = async function handler(req, res) {
  const pendentes = await loja.listar('pr-pendente/', 500);
  const feitos = [];
  for (const b of pendentes) {
    if (Date.now() - new Date(b.uploadedAt).getTime() < PRAZO) continue;
    const c = b.pathname.split('/').pop().replace(/\.json$/, '');
    try {
      if (await pr.ultimaEscolha(c)) { await loja.apagar(b.url); continue; }
      await pr.aplicar(c, 'bom', 'automatico-24h');
      feitos.push(c);
    } catch (err) {
      console.error('cron-pos-reuniao', c, err);
    }
  }
  res.status(200).json({ ok: true, pendentes: pendentes.length, aplicados: feitos });
};
