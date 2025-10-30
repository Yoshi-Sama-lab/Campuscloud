// Import Firebase
import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.0.0/firebase-app.js';
import { 
    getAuth, 
    createUserWithEmailAndPassword, 
    signInWithEmailAndPassword, 
    updateProfile,
    onAuthStateChanged 
} from 'https://www.gstatic.com/firebasejs/9.0.0/firebase-auth.js';

// Firebase Configuration
const firebaseConfig = {
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

// ===== CHECK IF ALREADY LOGGED IN - FIXED =====
onAuthStateChanged(auth, (user) => {
    if (user) {
        console.log('✅ Already logged in as:', user.email);

        window.location.replace('dashboard.html');
    }
});

// ===== TAB SWITCHING =====
const tabBtns = document.querySelectorAll('.tab-btn');
const forms = document.querySelectorAll('.auth-form');

tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        const tabName = btn.dataset.tab;
        
        // Update active tab button
        tabBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        
        // Update active form
        forms.forEach(form => {
            if (form.id === `${tabName}Form`) {
                form.classList.add('active');
            } else {
                form.classList.remove('active');
            }
        });
    });
});

// ===== LOGIN FORM =====
document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const email = document.getElementById('loginEmail').value;
    const password = document.getElementById('loginPassword').value;
    
    try {
        console.log('🔐 Logging in...');
        await signInWithEmailAndPassword(auth, email, password);
        // Don't redirect here - let onAuthStateChanged handle it
        showNotification('✅ Login successful!', 'success');
    } catch (error) {
        console.error('Login error:', error);
        showNotification('❌ Login failed: ' + error.message, 'error');
    }
});

// ===== REGISTER FORM =====
document.getElementById('registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const name = document.getElementById('registerName').value;
    const email = document.getElementById('registerEmail').value;
    const password = document.getElementById('registerPassword').value;
    
    if (password.length < 6) {
        showNotification('❌ Password must be at least 6 characters', 'error');
        return;
    }
    
    try {
        console.log('📝 Registering...');
        const userCredential = await createUserWithEmailAndPassword(auth, email, password);
        
        // Update profile with name
        await updateProfile(userCredential.user, {
            displayName: name
        });
        
        // Don't redirect here - let onAuthStateChanged handle it
        showNotification('✅ Registration successful!', 'success');
    } catch (error) {
        console.error('Registration error:', error);
        showNotification('❌ Registration failed: ' + error.message, 'error');
    }
});

// ===== NOTIFICATION HELPER =====
function showNotification(message, type = 'info') {
    const notification = document.getElementById('notification');
    if (!notification) return;
    
    notification.textContent = message;
    notification.className = `notification ${type} show`;
    
    setTimeout(() => {
        notification.classList.remove('show');
    }, 4000);
}

console.log('✅ Auth.js loaded');
