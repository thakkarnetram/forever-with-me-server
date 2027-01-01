const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const env = require('./config/env');
const authRouter = require('./routers/authRouter');
const photoRouter = require('./routers/photoRouter');
const recordRouter = require('./routers/recordRouter');
const {notFound, errorHandler} = require('./middleware/errors');

const app = express();
app.set('trust proxy', env.trustProxy);
app.use(helmet());
app.use(cors());
app.use('/api/v1', photoRouter); // before the small body limit below
app.use(express.json({limit: '100kb'}));

app.get('/health', (req, res) => res.json({ok: true}));
app.use('/api/v1', authRouter, recordRouter);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
