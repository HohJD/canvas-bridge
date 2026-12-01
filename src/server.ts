import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 8787);
createApp().listen(port, () => {
  console.log(`Canvas Bridge listening on http://localhost:${port}`);
});
