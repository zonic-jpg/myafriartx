/** Tap-to-chat: opens the person's own WhatsApp with the message ready. They choose who to send it to. Free, nothing is sent by the app. */
export const waShare = (text: string): string => "https://wa.me/?text=" + encodeURIComponent(text);
