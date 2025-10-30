// Import Firebase modules
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.3.1/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.3.1/firebase-auth.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/10.3.1/firebase-firestore.js';
import { getStorage } from 'https://www.gstatic.com/firebasejs/10.3.1/firebase-storage.js';

// Your Firebase configuration
const firebaseConfig = {
  
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);

export { auth, db, storage };
