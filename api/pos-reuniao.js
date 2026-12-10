// GET  ?c=<contactId>&k=<chave>  → nome do lead e escolha já feita (e marca a página como aberta)
// POST {c, k, escolha}           → aplica a escolha no GHL. Ver _posreuniao.js.
const pr = require('./_posreuniao.js');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const b = req.method === 'POST'
    ? (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}))
    : (req.query || {});
  if (b.k !== pr.CHAVE) return res.status(403).json({ ok: false, erro: 'link inválido' });
  if (!pr.idValido(b.c)) return res.status(400).json({ ok: false, erro: 'contacto inválido' });

  try {
    const k = await pr.contacto(b.c);
    if (!k) return res.status(404).json({ ok: false, erro: 'contacto não encontrado' });

    if (req.method === 'GET') {
      const feita = await pr.ultimaEscolha(b.c);
      if (!feita) await pr.marcarAberta(b.c, k.nome);
      return res.status(200).json({ ok: true, nome: k.nome, feita });
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false });
    if (!pr.ESCOLHAS[b.escolha]) return res.status(400).json({ ok: false, erro: 'escolha inválida' });

    const log = await pr.aplicar(b.c, b.escolha, 'tiago');
    return res.status(200).json({ ok: true, nome: k.nome, escolha: b.escolha, log });
  } catch (err) {
    console.error('pos-reuniao', err);
    return res.status(500).json({ ok: false, erro: String(err).slice(0, 200) });
  }
};
