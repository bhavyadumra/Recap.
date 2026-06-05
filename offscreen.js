/**
 * offscreen.js — Runs inside the offscreen document.
 * Handles MediaRecorder for tab audio capture (MV3 restriction workaround).
 */

let mediaRecorder = null;
let audioChunks   = [];
let streamRef     = null;

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  switch (msg.type) {
    case 'OFFSCREEN_START_RECORDING':
      startRecording(msg.streamId, sendResponse);
      return true; // async

    case 'OFFSCREEN_STOP_RECORDING':
      stopRecording(sendResponse);
      return true; // async

    case 'OFFSCREEN_STATUS':
      sendResponse({ recording: mediaRecorder?.state === 'recording' });
      return false;
  }
});

async function startRecording(streamId, sendResponse) {
  try {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      sendResponse({ ok: false, error: 'Already recording' });
      return;
    }

    audioChunks = [];

    // Get the captured stream using the provided stream ID
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: streamId,
        },
      },
      video: false,
    });

    streamRef = stream;

    // Use opus codec for best quality/size tradeoff
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm';

    mediaRecorder = new MediaRecorder(stream, { mimeType });

    mediaRecorder.ondataavailable = e => {
      if (e.data.size > 0) audioChunks.push(e.data);
    };

    mediaRecorder.onstop = () => {
      const blob = new Blob(audioChunks, { type: mimeType });
      blobToBase64(blob).then(b64 => {
        chrome.runtime.sendMessage({
          type:     'OFFSCREEN_RECORDING_DONE',
          audioB64: b64,
          mimeType,
        });
      });
    };

    // Collect data every 10 seconds
    mediaRecorder.start(10000);
    sendResponse({ ok: true });
  } catch (err) {
    sendResponse({ ok: false, error: err.message });
  }
}

function stopRecording(sendResponse) {
  if (!mediaRecorder) {
    sendResponse({ ok: false, error: 'No active recorder' });
    return;
  }
  try {
    if (mediaRecorder.state !== 'inactive') {
      mediaRecorder.stop();
    }
    if (streamRef) {
      streamRef.getTracks().forEach(t => t.stop());
      streamRef = null;
    }
    sendResponse({ ok: true });
  } catch (err) {
    sendResponse({ ok: false, error: err.message });
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      // result is like "data:audio/webm;base64,AAAA..."
      const b64 = reader.result.split(',')[1];
      resolve(b64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
