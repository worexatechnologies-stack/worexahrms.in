'use client';

import { useAuthStore } from '@/store/useAuthStore';
import { playToastSound, playNotifSound } from '@/utils/audioHelper';
import { getVoices, getSpeakText, isImportantMessage, selectPreferredVoice, speakMessage } from '@/utils/speechHelper';

const SPOKEN_STORAGE_KEY = 'hrms_spoken_event_ids';
const MAX_SPOKEN_IDS = 300;
const recentText = new Map();
const speechQueue: any[] = [];
let speaking = false;

export const sanitizeErrorMessage = (message) => {
  if (!message || typeof message !== 'string') return 'Unable to complete the request. Please try again.';
  const msg = message.toLowerCase();

  if (
    msg.includes('mongodb') ||
    msg.includes('mongo') ||
    msg.includes('bulk write') ||
    msg.includes('e11000') ||
    msg.includes('php') ||
    msg.includes('stack trace') ||
    msg.includes('exception') ||
    msg.includes('fatal error') ||
    msg.includes('warning:') ||
    msg.includes('notice:') ||
    msg.includes('c:\\') ||
    msg.includes('/var/') ||
    msg.includes('/home/') ||
    msg.includes('vendor\\') ||
    msg.includes('vendor/') ||
    /\bhttp\s*(status)?\s*\d{3}\b/i.test(message) ||
    /\b(500|503|404|403|401)\b/.test(msg)
  ) {
    return 'Unable to complete the request. Please try again.';
  }

  if (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('socket') ||
    msg.includes('offline') ||
    msg.includes('network')
  ) {
    return 'Network issue. Please check your connection.';
  }

  if (msg.includes('permission') || msg.includes('forbidden') || msg.includes('access denied')) {
    return 'Permission denied.';
  }

  return message;
};

const getSpokenIds = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(SPOKEN_STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const hasSpoken = (eventId) => {
  if (!eventId) return false;
  return getSpokenIds().includes(eventId);
};

const markSpoken = (eventId) => {
  if (!eventId) return;
  const ids = getSpokenIds().filter(id => id !== eventId);
  ids.push(eventId);
  localStorage.setItem(SPOKEN_STORAGE_KEY, JSON.stringify(ids.slice(-MAX_SPOKEN_IDS)));
};

const shouldSkipRecentText = (text) => {
  const now = Date.now();
  const last = recentText.get(text);
  recentText.set(text, now);

  for (const [key, value] of recentText.entries()) {
    if (now - value > 15000) recentText.delete(key);
  }

  return last && now - last < 5000;
};

const processSpeechQueue = async () => {
  if (speaking) return;
  speaking = true;

  while (speechQueue.length > 0) {
    const item = speechQueue.shift();
    const state = useAuthStore.getState();
    if (!state.voiceEnabled && !item.force) continue;

    await speakMessage(
      item.text,
      item.volume ?? state.voiceVolume,
      true,
      item.voiceName ?? state.selectedVoice ?? ''
    );

    if (item.eventId) markSpoken(item.eventId);
  }

  speaking = false;
};

const enqueueSpeech = ({ text, eventId = '', force = false, dedupe = true, volume, voiceName }: any) => {
  if (!text) return;
  if (dedupe && eventId && hasSpoken(eventId)) return;
  if (dedupe && !eventId && shouldSkipRecentText(text)) return;

  if (eventId) markSpoken(eventId);

  speechQueue.push({ text, eventId, force, volume, voiceName });
  processSpeechQueue();
};

const playConfiguredSound = (type, volume, isNotification = false) => {
  if (isNotification || type === 'notif' || type === 'notification') playNotifSound(volume);
  else playToastSound(type, volume);
};

export const notificationService = {
  notify({
    type = 'info',
    message = '',
    speak = true,
    sound = true,
    toast = true,
    muteSound = false,
    muteVoice = false,
    eventId = '',
    speakText = '',
    forceSpeak = false,
    dedupe = true,
    title = '',
  }: any = {}) {
    const state = useAuthStore.getState();
    const cleanMessage = type === 'error' ? sanitizeErrorMessage(message) : String(message || '');
    let cleanSpeakText = type === 'error' ? sanitizeErrorMessage(speakText || message) : String(speakText || message || '');

    const isHr = state.user?.role === 'hr' || state.user?.role === 'ceo';
    cleanSpeakText = getSpeakText(title, cleanSpeakText, isHr);

    if (toast && cleanMessage) {
      state.addToast(cleanMessage, type);
    }

    // Native OS notification (Windows toast)
    if (title && cleanMessage && 'Notification' in window) {
      if (Notification.permission === 'granted') {
        try {
          new Notification(title, { body: cleanMessage, icon: '/logo.png' });
        } catch (e) {
          // silent
        }
      } else if (Notification.permission === 'default') {
        Notification.requestPermission();
      }
    }

    if (sound && !muteSound && state.soundEnabled) {
      if (!dedupe || !eventId || !hasSpoken(eventId + '_sound')) {
        if (eventId) markSpoken(eventId + '_sound');
        try {
          playConfiguredSound(type, state.voiceVolume, Boolean(eventId));
        } catch (e) {
          if (e.message === 'AutoplayBlocked') {
            state.addToast('Please click Test Sound once to enable notification sounds.', 'warning');
          } else {
            console.warn('Audio play failed:', e);
          }
        }
      }
    }

    if (
      speak &&
      !muteVoice &&
      state.voiceEnabled &&
      cleanSpeakText &&
      (forceSpeak || isImportantMessage(cleanSpeakText))
    ) {
      enqueueSpeech({
        text: cleanSpeakText,
        eventId,
        force: forceSpeak,
        dedupe,
        volume: state.voiceVolume,
        voiceName: state.selectedVoice,
      });
    }
  },

  notifySuccess(message: any, options: any = {}) {
    this.notify({ type: 'success', message, ...options });
  },

  notifyError(message: any, options: any = {}) {
    this.notify({ type: 'error', message, ...options });
  },

  notifyWarning(message: any, options: any = {}) {
    this.notify({ type: 'warning', message, ...options });
  },

  speak(text: any, options: any = {}) {
    const state = useAuthStore.getState();
    if (!state.voiceEnabled && !options.force) return;
    enqueueSpeech({
      text: String(text || ''),
      eventId: options.eventId,
      force: options.force,
      dedupe: options.dedupe !== false,
      volume: options.volume ?? state.voiceVolume,
      voiceName: options.voiceName ?? state.selectedVoice,
    });
  },

  playSound(type: any = 'info', volume: any = undefined) {
    const state = useAuthStore.getState();
    if (!state.soundEnabled) return;
    try {
      playConfiguredSound(type, volume ?? state.voiceVolume);
    } catch (e: any) {
      if (e?.message === 'AutoplayBlocked') {
        state.addToast('Please click Test Sound once to enable notification sounds.', 'warning');
      } else {
        console.warn('Audio play failed:', e);
      }
    }
  },

  async testVoice(text: any = 'This is a test of the voice alert system.', options: any = {}) {
    const state = useAuthStore.getState();
    enqueueSpeech({
      text: String(text || 'This is a test of the voice alert system.'),
      force: true,
      dedupe: false,
      volume: options.volume ?? state.voiceVolume,
      voiceName: options.voiceName ?? state.selectedVoice,
    });
  },

  testSound(volume: any = undefined) {
    const state = useAuthStore.getState();
    playNotifSound(volume ?? state.voiceVolume);
  },

  async getAvailableVoices() {
    return getVoices();
  },

  async getPreferredVoiceName(selectedVoice = '') {
    const voices = await getVoices();
    return selectPreferredVoice(voices, selectedVoice)?.name || '';
  },

  setPreferences({ soundEnabled, voiceEnabled, voiceVolume, selectedVoice }) {
    const state = useAuthStore.getState();
    if (typeof soundEnabled !== 'undefined') state.setSoundEnabled(soundEnabled);
    if (typeof voiceEnabled !== 'undefined') state.setVoiceEnabled(voiceEnabled);
    if (typeof voiceVolume !== 'undefined') state.setVoiceVolume(voiceVolume);
    if (typeof selectedVoice !== 'undefined') state.setSelectedVoice(selectedVoice);
  },

  hasSpoken,
  markSpoken,

  /** Request native OS notification permission (Windows toast) */
  requestNativePermission() {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  },
};
