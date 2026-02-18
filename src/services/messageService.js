import Message from '../message.js';

export async function saveMessage({ session, from, to, body, direction, mediaPath }) {
  try {
    await Message.create({
      session,
      from,
      to,
      body,
      timestamp: new Date(),
      direction,
      mediaPath
    });
  } catch (err) {
    console.error('[MongoDB] Falha ao salvar mensagem:', err.message);
  }
}