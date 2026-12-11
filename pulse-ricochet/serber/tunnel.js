// PULSE RICOCHET: Online Tunnel & Server Starter
const { spawn } = require('child_process');

console.clear();
console.log('===============================================================');
console.log('   ⚡ PULSE RICOCHET インターネット公開サーバー');
console.log('===============================================================\n');

require('./server.js');

console.log('[2/2] インターネット公開URLを発行中 (Pinggy Tunnel)...\n');
const ssh = spawn('ssh', [
  '-p', '443',
  '-R0:localhost:3000',
  '-o', 'StrictHostKeyChecking=no',
  '-o', 'ServerAliveInterval=30',
  'qr@a.pinggy.io'
], { stdio: ['inherit', 'pipe', 'pipe'] });

let urlFound = false;
function handleOutput(data) {
  const str = data.toString();
  process.stdout.write(str);
  const match = str.match(/https:\/\/[a-z0-9\-]+\.a\.pinggy\.link/i);
  if (match && !urlFound) {
    urlFound = true;
    console.log('\n===============================================================');
    console.log('  🎉 公開URLが発行されました: ' + match[0]);
    console.log('===============================================================\n');
  }
}

ssh.stdout.on('data', handleOutput);
ssh.stderr.on('data', handleOutput);
ssh.on('error', (err) => console.error('SSH起動エラー:', err.message));
process.on('SIGINT', () => {
  if (ssh) ssh.kill();
  process.exit(0);
});
