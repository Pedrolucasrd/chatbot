import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema({
    session: String,
    from: String,
    to: String,
    body: String,
    timestamp: Date,
    mediaPath: String,
    direction: { type: String, enum: ['in', 'out'] }
}, { timestamps: true });

export default mongoose.model('Message', messageSchema);