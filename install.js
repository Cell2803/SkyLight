'use strict';

let installPrompt;
const windowsPC = /^Win/i.test(navigator.userAgentData?.platform || navigator.platform) ||
  /Windows NT/i.test(navigator.userAgent);
const standalone = matchMedia('(display-mode: standalone)');
function refreshInstall() {
  $('install').hidden = standalone.matches || !!navigator.standalone || location.protocol === 'file:';
  $('promptInstall').hidden = !installPrompt;
}
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  refreshInstall();
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  $('installHelp').close();
  $('install').hidden = true;
  toast('SkyLight instalado.');
});
standalone.addEventListener('change', refreshInstall);
$('install').onclick = () => $('installHelp').showModal();
$('promptInstall').onclick = async () => {
  const request = installPrompt;
  installPrompt = null;
  refreshInstall();
  try {
    await request.prompt();
    if ((await request.userChoice).outcome === 'accepted') $('installHelp').close();
  } catch {
    toast('Use o menu do navegador para instalar.');
  }
};
function networkStatus() {
  $('offline').hidden = navigator.onLine;
  $('windowsInstall').hidden = !windowsPC || !navigator.onLine;
}
window.addEventListener('offline', networkStatus);
window.addEventListener('online', networkStatus);
networkStatus();
refreshInstall();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('/sw.js', {updateViaCache:'none'}).catch(() => {
    if (navigator.onLine) toast('Abertura offline indisponível neste navegador.');
  });
}
