const { cmd } = require('../arslan');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const { Sticker, StickerTypes } = require('wa-sticker-formatter');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path;
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

ffmpeg.setFfmpegPath(ffmpegPath);

function unwrap(message) {
    let value = message || {};
    for (let i = 0; i < 6; i++) {
        const next = value.viewOnceMessage?.message ||
            value.viewOnceMessageV2?.message ||
            value.viewOnceMessageV2Extension?.message ||
            value.ephemeralMessage?.message ||
            value.documentWithCaptionMessage?.message;
        if (!next) break;
        value = next;
    }
    return value;
}

async function quotedMedia(m) {
    if (!m.quoted) throw new Error('Kisi image ya video ko reply karein.');
    const raw = unwrap(m.quoted.message || m.quoted.msg || m.quoted);
    const type = Object.keys(raw).find(k => ['imageMessage', 'videoMessage', 'stickerMessage'].includes(k));
    if (!type) throw new Error('Sirf image, video ya sticker supported hai.');
    const kind = type.replace('Message', '').toLowerCase();
    const stream = await downloadContentFromMessage(raw[type], kind);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return { buffer: Buffer.concat(chunks), kind, message: raw[type] };
}

async function makeSticker(buffer, options = {}) {
    const sticker = new Sticker(buffer, {
        pack: String(options.pack || 'ALI KING'),
        author: String(options.author || 'ALI KING'),
        type: StickerTypes.FULL,
        quality: 75
    });
    return sticker.toBuffer();
}

async function videoSticker(buffer) {
    const id = crypto.randomBytes(8).toString('hex');
    const input = path.join(os.tmpdir(), `ali-${id}.mp4`);
    const output = path.join(os.tmpdir(), `ali-${id}.webp`);
    fs.writeFileSync(input, buffer);
    try {
        await new Promise((resolve, reject) => {
            ffmpeg(input)
                .outputOptions([
                    '-t', '8', '-an', '-vcodec', 'libwebp',
                    '-vf', "fps=15,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000",
                    '-loop', '0', '-preset', 'default', '-q:v', '70',
                    '-vsync', '0'
                ])
                .on('end', resolve).on('error', reject).save(output);
        });
        return fs.readFileSync(output);
    } finally {
        for (const file of [input, output]) {
            try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch (_) {}
        }
    }
}

cmd({
    pattern: 'as',
    alias: ['videosticker', 'vidsticker', 'vsticker'],
    desc: 'Reply to a short video to convert it into an animated sticker (silent)',
    category: 'sticker',
    react: '🎞️',
    use: '.as (reply to a video)',
    filename: __filename
}, async (conn, mek, m, ctx) => {
    try {
        const media = await quotedMedia(m);
        if (media.kind !== 'video') return ctx.reply('❌ .as ke liye video ko reply karein.');
        if (media.buffer.length > 15 * 1024 * 1024) return ctx.reply('❌ Video 15 MB se chhoti honi chahiye.');
        await ctx.reply('🎞️ Video sticker ban raha hai. Yaad rahe: WhatsApp animated stickers mein sound support nahi hota.');
        const webp = await videoSticker(media.buffer);
        // Send FFmpeg's animated WebP directly so animation is preserved.
        await conn.sendMessage(ctx.from || m.chat, { sticker: webp }, { quoted: mek });
    } catch (error) {
        console.error('[ALI KING .as]', error);
        return ctx.reply(`❌ ${error.message || 'Video sticker convert nahi ho saka.'}`);
    }
});

cmd({
    pattern: 'addmeta',
    alias: ['stickermeta', 'setsticker'],
    desc: 'Add ALI KING pack and author metadata to replied media',
    category: 'sticker',
    react: '🏷️',
    use: '.addmeta [pack name | author] (reply to image/video/sticker)',
    filename: __filename
}, async (conn, mek, m, ctx) => {
    try {
        const media = await quotedMedia(m);
        const parts = String(ctx.q || '').split('|').map(x => x.trim());
        const pack = (parts[0] || 'ALI KING').slice(0, 64);
        const author = (parts[1] || 'ALI KING').slice(0, 64);
        let source = media.buffer;
        if (media.kind === 'video') source = await videoSticker(source);
        const result = await makeSticker(source, { pack, author });
        await conn.sendMessage(ctx.from || m.chat, { sticker: result }, { quoted: mek });
    } catch (error) {
        console.error('[ALI KING .addmeta]', error);
        return ctx.reply(`❌ ${error.message || 'Sticker metadata add nahi ho saka.'}`);
    }
});
