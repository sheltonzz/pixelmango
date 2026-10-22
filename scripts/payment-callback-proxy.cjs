// Expose only the payment callback, preserving the raw signed request body.
const http = require('node:http');
const CALLBACK = '/api/pay/wechat/notify';
const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/healthz') {
    res.writeHead(200, {'Content-Type': 'application/json'});
    return res.end(JSON.stringify({tunnel: 'ready', payment: 'not_verified'}));
  }
  if (req.method !== 'POST' || req.url !== CALLBACK) {
    res.writeHead(404); return res.end('Not found');
  }
  const chunks = []; let size = 0;
  req.on('data', chunk => {
    size += chunk.length;
    if (size > 1024 * 1024) { res.writeHead(413); res.end(); req.destroy(); }
    else chunks.push(chunk);
  });
  req.on('end', () => {
    if (res.writableEnded) return;
    const body = Buffer.concat(chunks);
    const headers = {'content-type': 'application/json', 'content-length': body.length};
    for (const key of ['wechatpay-signature', 'wechatpay-timestamp', 'wechatpay-nonce', 'wechatpay-serial', 'wechatpay-signature-type']) {
      if (req.headers[key]) headers[key] = req.headers[key];
    }
    const upstream = http.request({hostname: '127.0.0.1', port: 3001, path: CALLBACK, method: 'POST', headers, timeout: 8000}, response => {
      // Never treat the website's HTML fallback as a successful payment callback.
      const type = response.headers['content-type'] || '';
      if (response.statusCode !== 204 && !type.includes('application/json')) {
        response.resume(); res.writeHead(503); return res.end('Payment callback unavailable');
      }
      res.writeHead(response.statusCode, {'content-type': type || 'application/json'});
      response.pipe(res);
    });
    upstream.on('timeout', () => upstream.destroy(new Error('Timeout')));
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(503); res.end('Payment service unavailable'); });
    upstream.end(body);
  });
});
server.listen(3002, '127.0.0.1', () => console.log('Payment callback proxy listening on 127.0.0.1:3002'));
