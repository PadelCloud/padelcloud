const REQUIRED = ['MONGO_URL', 'JWT_PRIVATE_KEY', 'JWT_PUBLIC_KEY'];

const missing = REQUIRED.filter((name) => !process.env[name]);
if (missing.length) {
  throw new Error(`Faltan variables de entorno: ${missing.join(', ')}`);
}

if (process.env.SENDGRID_API_KEY && !process.env.SENDGRID_FROM) {
  throw new Error('Con SENDGRID_API_KEY hace falta SENDGRID_FROM (remitente verificado en SendGrid)');
}

const pem = (value) => value.replace(/\\n/g, '\n');
const trustProxy = (value) => {
  if (!value) return false;
  return /^\d+$/.test(value) ? Number(value) : value;
};

module.exports = {
  port: Number(process.env.PORT) || 3000,
  trustProxy: trustProxy(process.env.TRUST_PROXY),
  rabbitmqUrl: process.env.RABBITMQ_URL || '',
  mongoUrl: process.env.MONGO_URL,
  jwtPrivateKey: pem(process.env.JWT_PRIVATE_KEY),
  jwtPublicKey: pem(process.env.JWT_PUBLIC_KEY),
  sendgrid: {
    apiKey: process.env.SENDGRID_API_KEY || '',
    from: process.env.SENDGRID_FROM || '',
    url: process.env.SENDGRID_URL || 'https://api.sendgrid.com/v3/mail/send',
    dailyLimit: Number(process.env.SENDGRID_DAILY_LIMIT) || 0,
  },
};
