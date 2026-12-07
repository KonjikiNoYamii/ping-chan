import Express, { type Application, type Request, type Response } from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { errorHandler } from './middlewares/error.handler';

const app: Application = Express();

app.use(helmet());
app.use(Express.json());
app.use(morgan('dev'));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ success: true, data: { status: 'OK' } });
});

app.use((req: Request, res: Response) => {
  res.status(400).json({
    success: false,
    error: {
      code: 'ROUTE NOT FOUND',
      message: `Route ${req.method} ${req.originalUrl} tidak ditemukan`,
      details: [],
    },
  });
});

app.use(errorHandler)

export default app