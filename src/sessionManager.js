import * as wppconnect from '@wppconnect-team/wppconnect'; // <--- MUDANÇA AQUI
import Message from './message.js';
import path from 'path';
import { writeFileSync, mkdirSync, existsSync } from 'fs';

const sessions = new Map();
const webhookUrl = 'http://localhost:3000/webhook-inbox';

export async function startSession(sessionName) {
  if (sessions.has(sessionName)) {
    sessions.delete(sessionName);
  }

  sessions.set(sessionName, { client: null, qr: null, status: 'STARTING' });

  try {
    // A sintaxe do create é 99% igual, mas mais estável
    const client = await wppconnect.create({
      session: sessionName,
      catchQR: (base64Qr, asciiQR, attempts) => {
        console.log(`[${sessionName}] > NOVO QR CODE (Tentativa ${attempts})`);
        
        // WPPConnect às vezes manda o ASCII separado, vamos logar se existir
        if (asciiQR) {
            console.log(asciiQR); 
        } else {
             console.log('Use o link/imagem para ler o QR.');
        }

        const sessionData = sessions.get(sessionName);
        if (sessionData) {
          sessionData.qr = base64Qr;
          sessionData.status = 'QR_CODE';
          sessions.set(sessionName, sessionData);
        }
      },
      statusFind: (statusSession, session) => {
        console.log(`[${sessionName}] Status WPP: ${statusSession}`);
        
        if (statusSession === 'inChat' || statusSession === 'isLogged') {
            const current = sessions.get(sessionName);
            if(current) {
                current.status = 'CONNECTED';
                current.qr = null;
                sessions.set(sessionName, current);
            }
        }
      },
      headless: false, // Mantenha false para ver o navegador e garantir que carrega
      devtools: false,
      useChrome: true,
      debug: false,
      logQR: true,
      browserArgs: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--no-zygote',
        '--disable-gpu'
      ]
    });

    onClientConnected(sessionName, client);
    return client;

  } catch (err) {
    console.error(`[${sessionName}] Erro fatal:`, err);
    sessions.set(sessionName, { client: null, qr: null, status: 'ERROR' });
  }
}

function onClientConnected(sessionName, client) {
  console.log(`[${sessionName}] ✅ CONECTADO VIA WPPCONNECT!`);
  sessions.set(sessionName, { client: client, qr: null, status: 'CONNECTED' });
  setupMessageListener(client, sessionName);
}

// -- Funções auxiliares (Não mudam nada para o seu index.js) --
export function getSession(sessionName) {
  const data = sessions.get(sessionName);
  return (data && data.status === 'CONNECTED') ? data.client : null;
}

export function getSessionData(sessionName) {
  return sessions.get(sessionName);
}

export function getAllSessions() {
  const list = [];
  sessions.forEach((value, key) => {
    list.push({ session: key, status: value.status });
  });
  return list;
}

export function getSessionQR(sessionName) {
  const data = sessions.get(sessionName);
  return data?.qr || null;
}

function setupMessageListener(client, sessionName) {
  client.onMessage(async (message) => {
    if (message.from === 'status@broadcast') return;
    
    console.log(`[${sessionName}] Msg recebida: ${message.body}`);

    // Logica de download de midia no WPPConnect
    let mediaPath = null;
    if (message.type === 'image' || message.type === 'audio' || message.type === 'ptt' || message.type === 'document') {
        try {
            // downloadMedia retorna o buffer direto no WPPConnect
            const buffer = await client.downloadMedia(message);
            if (buffer) {
                const mediaDir = path.join('media', sessionName);
                if (!existsSync(mediaDir)) mkdirSync(mediaDir, { recursive: true });
                const fileName = `${Date.now()}_${message.id}.bin`; // Melhore a extensão depois se quiser
                mediaPath = path.join(mediaDir, fileName);
                writeFileSync(mediaPath, buffer);
            }
        } catch (e) {
            console.error('Erro download midia:', e);
        }
    }

    try {
        await Message.create({
            session: sessionName, from: message.from, to: 'meu_bot',
            body: message.body, timestamp: new Date(), direction: 'in', mediaPath
        });
        // Webhook...
        await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ session: sessionName, from: message.from, body: message.body, timestamp: new Date(), mediaPath })
        });
    } catch(e) {}
  });
}