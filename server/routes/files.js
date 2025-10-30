const express = require('express');
const multer = require('multer');
const crypto = require('crypto'); // Use built-in crypto instead of uuid
const streamifier = require('streamifier');
const { db, cloudinary } = require('../config/firebase');
const authMiddleware = require('../middleware/auth');

const router = express.Router();

// Configure multer for memory storage
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB limit
  fileFilter: (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|gif|pdf|doc|docx|txt|zip|mp4|mp3|webp|svg/;
    const extname = allowedTypes.test(file.originalname.split('.').pop().toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);
    
    if (extname && mimetype) {
      return cb(null, true);
    } else {
      cb(new Error('Invalid file type'));
    }
  }
});

// Helper function to upload buffer to Cloudinary
const uploadToCloudinary = (buffer, options = {}) => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        resource_type: 'auto',
        folder: 'campuscloud',
        ...options
      },
      (error, result) => {
        if (error) {
          reject(error);
        } else {
          resolve(result);
        }
      }
    );
    
    streamifier.createReadStream(buffer).pipe(uploadStream);
  });
};

// Upload file
router.post('/upload', authMiddleware, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    const shareLink = crypto.randomUUID(); // Use crypto.randomUUID() instead of uuidv4()
    
    // Upload to Cloudinary
    const cloudinaryResult = await uploadToCloudinary(req.file.buffer, {
      public_id: `${req.user.uid}/${shareLink}_${req.file.originalname.replace(/\s+/g, '_')}`,
      resource_type: 'auto'
    });

    // Save file metadata to Firestore
    const fileDoc = {
      originalName: req.file.originalname,
      cloudinaryPublicId: cloudinaryResult.public_id,
      cloudinaryUrl: cloudinaryResult.secure_url,
      size: req.file.size,
      mimeType: req.file.mimetype,
      uploadedBy: req.user.uid,
      uploaderEmail: req.user.email,
      shareLink: shareLink,
      downloads: 0,
      maxDownloads: 10,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours
      isConverted: false,
      cloudinaryResourceType: cloudinaryResult.resource_type
    };

    const docRef = await db.collection('files').add(fileDoc);

    res.json({
      message: 'File uploaded successfully',
      file: {
        id: docRef.id,
        originalName: fileDoc.originalName,
        size: fileDoc.size,
        shareLink: fileDoc.shareLink,
        expiresAt: fileDoc.expiresAt,
        url: cloudinaryResult.secure_url
      }
    });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ message: 'Upload failed', error: error.message });
  }
});

// Get user files
router.get('/my-files', authMiddleware, async (req, res) => {
  try {
    const filesSnapshot = await db.collection('files')
      .where('uploadedBy', '==', req.user.uid)
      .where('expiresAt', '>', new Date())
      .orderBy('expiresAt', 'desc')
      .orderBy('createdAt', 'desc')
      .get();

    const files = [];
    filesSnapshot.forEach(doc => {
      const data = doc.data();
      files.push({
        id: doc.id,
        ...data,
        createdAt: data.createdAt.toDate(),
        expiresAt: data.expiresAt.toDate()
      });
    });

    res.json(files);
  } catch (error) {
    console.error('Failed to fetch files:', error);
    res.status(500).json({ message: 'Failed to fetch files', error: error.message });
  }
});

// Download file by share link
router.get('/download/:shareLink', async (req, res) => {
  try {
    const filesSnapshot = await db.collection('files')
      .where('shareLink', '==', req.params.shareLink)
      .where('expiresAt', '>', new Date())
      .limit(1)
      .get();

    if (filesSnapshot.empty) {
      return res.status(404).json({ message: 'File not found or expired' });
    }

    const fileDoc = filesSnapshot.docs[0];
    const fileData = fileDoc.data();

    if (fileData.downloads >= fileData.maxDownloads) {
      return res.status(403).json({ message: 'Download limit exceeded' });
    }

    // Increment download count
    await fileDoc.ref.update({
      downloads: fileData.downloads + 1
    });

    // Redirect to Cloudinary URL with download attachment
    const downloadUrl = cloudinary.url(fileData.cloudinaryPublicId, {
      resource_type: fileData.cloudinaryResourceType || 'auto',
      flags: 'attachment:' + fileData.originalName
    });

    res.redirect(downloadUrl);
  } catch (error) {
    console.error('Download error:', error);
    res.status(500).json({ message: 'Download failed', error: error.message });
  }
});

// Delete file
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const fileDoc = await db.collection('files').doc(req.params.id).get();

    if (!fileDoc.exists) {
      return res.status(404).json({ message: 'File not found' });
    }

    const fileData = fileDoc.data();
    
    if (fileData.uploadedBy !== req.user.uid) {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    // Delete from Cloudinary
    try {
      await cloudinary.uploader.destroy(fileData.cloudinaryPublicId, {
        resource_type: fileData.cloudinaryResourceType || 'auto'
      });
    } catch (cloudinaryError) {
      console.warn('Failed to delete from Cloudinary:', cloudinaryError);
    }

    // Delete from Firestore
    await fileDoc.ref.delete();

    res.json({ message: 'File deleted successfully' });
  } catch (error) {
    console.error('Delete error:', error);
    res.status(500).json({ message: 'Delete failed', error: error.message });
  }
});

module.exports = router;
