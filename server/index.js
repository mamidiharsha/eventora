import 'dotenv/config';
import { makeApp } from './app.js';
const port = process.env.PORT || 4000;
makeApp().listen(port, () => console.log(`Eventora API is running on http://localhost:${port}`));
