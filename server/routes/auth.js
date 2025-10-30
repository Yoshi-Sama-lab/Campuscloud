const express = require('express');
const { auth } = require('../config/firebase');
const authMiddleware = require('../middleware/auth');

const router = express.Router();

// Register user (Firebase handles this on client-side)
router.post('/register', async (req, res) => {
    try {
        const { name, email, password } = req.body;
        
        const userRecord = await auth.createUser({
            email,
            password,
            displayName: name
        });

        res.status(201).json({
            message: 'User created successfully',
            user: {
                uid: userRecord.uid,
                email: userRecord.email,
                name: userRecord.displayName
            }
        });
    } catch (error) {
        res.status(400).json({ 
            message: 'Registration failed', 
            error: error.message 
        });
    }
});

// Get current user
router.get('/me', authMiddleware, (req, res) => {
    res.json({
        user: {
            uid: req.user.uid,
            email: req.user.email,
            name: req.user.name
        }
    });
});

// Verify token
router.post('/verify', async (req, res) => {
    try {
        const { token } = req.body;
        const decodedToken = await auth.verifyIdToken(token);
        
        res.json({
            valid: true,
            user: {
                uid: decodedToken.uid,
                email: decodedToken.email,
                name: decodedToken.name || decodedToken.email
            }
        });
    } catch (error) {
        res.status(401).json({ valid: false, error: error.message });
    }
});

module.exports = router;
