import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { getAllSessions, getSessionQR, startSession, getSession, getSessionData } from './sessionManager.js';
import { saveMessage } from './services/messageService.js';
import Message from './message.js';

const app = express();
const port = 3000;

app.use(cors());
app.use(express.json());

// Conexão com MongoDB
mongoose.connect('mongodb://localhost:27017/whatsapp')
  .then(() => console.log('✅ Conectado ao MongoDB'))
  .catch(console.error);

// 1. Iniciar Sessão
app.post('/sessions/start', async (req, res) => {
  const { session } = req.body;

  if (!session) {
    return res.status(400).json({ error: 'Parâmetro "session" é obrigatório.' });
  }

  // Inicia o processo (não esperamos o await aqui para não travar a requisição HTTP)
  // O usuário deve consultar o QR Code em seguida
  startSession(session);

  return res.json({ 
    success: true, 
    message: `Processo de inicialização iniciado para "${session}". Vá para /sessions/qr/${session} para ver o QR Code.` 
  });
});

// 2. Ver QR Code (Interface HTML simples)
app.get('/sessions/qr/:session', (req, res) => {
  const { session } = req.params;
  const qr = getSessionQR(session);
  const data = getSessionData(session);

  if (!data) {
    return res.status(404).send('<h1>Sessão não encontrada</h1><p>Use POST /sessions/start primeiro.</p>');
  }

  if (data.status === 'CONNECTED') {
    return res.send('<h1>✅ Sessão Conectada!</h1><p>O bot está pronto para uso.</p>');
  }

  if (qr) {
    // Exibe o QR Code e atualiza a página a cada 5 segundos
    return res.send(`
      <html>
        <head><meta http-equiv="refresh" content="5"></head>
        <body style="text-align:center; font-family:sans-serif;">
          <h1>QR Code para: ${session}</h1>
          <img src="${qr}" style="width:300px; height:300px; border:1px solid #ccc;"/>
          <p>Abra o WhatsApp > Aparelhos Conectados > Conectar Aparelho</p>
        </body>
      </html>
    `);
  }

  // Se ainda não tem QR
  return res.send(`
    <html>
      <head><meta http-equiv="refresh" content="3"></head>
      <body>
        <h1>Carregando...</h1>
        <p>Status atual: ${data.status}</p>
        <p>Aguarde, a página irá atualizar automaticamente.</p>
      </body>
    </html>
  `);
});

// 3. Listar Sessões
app.get('/sessions', (req, res) => {
  res.json({ sessions: getAllSessions() });
});

// 4. Enviar mensagem (texto)
// Enviar mensagem (texto) - VERSÃO CORRIGIDA
app.post('/send-message', async (req, res) => {
  const { session, number, message, type } = req.body;

  if (!session || !number || !message) {
    return res.status(400).json({ error: 'Parâmetros obrigatórios: session, number, message.' });
  }

  // Pega o cliente conectado
  const client = getSession(session);
  if (!client) {
    return res.status(404).json({ error: 'Sessão não conectada ou não encontrada.' });
  }

  try {
    // 1. Formata o número corretamente
    // Remove caracteres especiais e garante o sufixo correto
    const cleanNumber = number.replace(/\D/g, ''); 
    const suffix = type === 'GROUP' ? '@g.us' : '@c.us';
    const to = cleanNumber.includes('@') ? cleanNumber : `${cleanNumber}${suffix}`;

    // 2. Verifica se o número existe no WhatsApp (apenas para contatos, não grupos)
    if (type !== 'GROUP') {
        try {
            // checkNumberStatus retorna se o número é válido e o ID correto (lidando com o 9 extra no BR)
            const profile = await client.checkNumberStatus(to);
            if (!profile.numberExists) {
                return res.status(400).json({ error: 'O número informado não possui WhatsApp.' });
            }
            // Usa o ID retornado pelo WhatsApp (mais seguro)
            // ex: corrige 5511999999999 para 551199999999 (sem o 9 em alguns casos de API)
            // mas vamos manter o 'to' original se o check passar, ou usar profile.id._serialized
        } catch (e) {
            console.log('Erro ao verificar número (pode ser erro de versão), tentando enviar mesmo assim...');
        }
    }

    // 3. Envia a mensagem
    const result = await client.sendText(to, message);

    // 4. Salva no banco
    await saveMessage({
      session,
      from: 'meu_bot',
      to,
      body: message,
      direction: 'out'
    });

    return res.json({ success: true, result });

  } catch (err) {
    console.error('Erro no envio:', err);
    return res.status(500).json({ 
        success: false,
        error: err.message,
        details: 'Se o erro for "markedUnread", tente reinstalar: npm i venom-bot@nightly'
    });
  }
});

// 5. Enviar mídia (arquivo)
app.post('/send-media', async (req, res) => {
  const { session, number, fileUrl, fileName, caption, type } = req.body;

  if (!session || !number || !fileUrl || !fileName) {
    return res.status(400).json({ error: 'Parâmetros obrigatórios faltando.' });
  }

  const client = getSession(session);
  if (!client) {
    return res.status(404).json({ error: 'Sessão não conectada.' });
  }

  const suffix = type === 'GROUP' ? '@g.us' : '@c.us';
  const to = number.includes('@') ? number : `${number}${suffix}`;

  try {
    const result = await client.sendFile(to, fileUrl, fileName, caption || '');

    await saveMessage({
      session,
      from: 'meu_bot',
      to,
      body: caption || `[Arquivo enviado: ${fileName}]`,
      direction: 'out'
    });

    return res.json({ success: true, result });
  } catch (err) {
    console.error('Erro ao enviar mídia:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 6. Webhook (Endpoint de recebimento)
app.post('/webhook-inbox', (req, res) => {
  // Apenas loga, já que o sessionManager já fez o trabalho pesado de salvar no banco
  // console.log('📩 Webhook recebeu dados:', req.body);
  res.sendStatus(200);
});

// Start
app.listen(port, () => {
  console.log(`✅ API do WhatsApp rodando em http://localhost:${port}`);
  console.log(`➡️  Para iniciar: POST http://localhost:${port}/sessions/start`);
});