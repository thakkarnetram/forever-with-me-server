const nodemailer = require('nodemailer');
const env = require('../config/env');

const transport =
  env.gmailUser && env.gmailPassword
    ? nodemailer.createTransport({
        service: 'gmail',
        auth: {user: env.gmailUser, pass: env.gmailPassword},
      })
    : null;

exports.sendCode = async (email, code) => {
  if (!transport) {
    // Never reached in production: env.js refuses to start without Gmail there.
    console.log(`[dev] Gmail is not set up. Sign-in code: ${code}`);
    return;
  }
  await transport.sendMail({
    from: `"Forever With Me" <${env.gmailUser}>`,
    to: email,
    subject: 'Your sign-in code',
    text: `${code} is your code for Forever With Me.\n\nIt works for 10 minutes. If you didn't ask for it, you can ignore this email.`,
  });
};
