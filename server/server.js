import 'dotenv/config'; // loads the .env file into process.env (must come first)
import app from './app.js'; // the app itself: all the middleware and routes
import { checkDatabase } from './lib/db.js';

// Start listening for requests
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);

  // Try the database once at startup so a wrong password shows up straight away in this console.
  checkDatabase()
    .then((info) => console.log(`Database connected: database "${info.database}", ${info.version.split(',')[0]}`))
    .catch((err) => console.warn(`Database NOT connected: ${err.message}`));
});
