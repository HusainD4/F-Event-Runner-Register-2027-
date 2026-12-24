import { monitorServer } from './server-status.js';

const button = document.getElementById('retryServer');
const message = document.getElementById('connectionMessage');

const check = monitorServer((available) => {
  if (available) {
    window.location.replace('/');
  } else {
    message.textContent = 'Server belum dapat dijangkau. Kami akan mencoba lagi secara otomatis.';
  }
});

button.addEventListener('click', async () => {
  button.disabled = true;
  message.innerHTML = '<span class="bounce-loader-wrap" role="status" aria-label="Memuat halaman"><span class="bounce-loader" aria-hidden="true"><span class="bounce-node"></span><span class="bounce-node"></span><span class="bounce-node"></span><span class="bounce-node"></span></span><span class="bounce-label">Memuat halaman...</span></span>';
  try {
    await check();
  } finally {
    button.disabled = false;
  }
});

check();
