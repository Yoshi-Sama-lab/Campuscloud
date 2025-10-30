const express = require('express');
const crypto = require('crypto'); // Use crypto instead of uuid
const { db, cloudinary } = require('../config/firebase');
const authMiddleware = require('../middleware/auth');

const router = express.Router();

// Convert image format using Cloudinary transformations
router.post('/image/:fileId', authMiddleware, async (req, res) => {
  try {
    const { format } = req.body;
    const fileDoc = await db.collection('files').doc(req.params.fileId).get();

    if (!fileDoc.exists) {
      return res.status(404).json({ message: 'File not found' });
    }

    const fileData = fileDoc.data();
    
    if (fileData.uploadedBy !== req.user.uid) {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    if (!fileData.mimeType.startsWith('image/')) {
      return res.status(400).json({ message: 'File is not an image' });
    }

    const shareLink = crypto.randomUUID(); // Changed from uuidv4() to crypto.randomUUID()
    const newPublicId = `${req.user.uid}/converted_${shareLink}`;

    // Use Cloudinary's transformation to convert format
    const transformedUrl = cloudinary.url(fileData.cloudinaryPublicId, {
      format: format,
      resource_type: 'image'
    });

    // Create a new version with the converted format
    const convertedResult = await new Promise((resolve, reject) => {
      cloudinary.uploader.upload(transformedUrl, {
        public_id: newPublicId,
        format: format,
        resource_type: 'image'
      }, (error, result) => {
        if (error) reject(error);
        else resolve(result);
      });
    });

    // Save converted file metadata
    const convertedFileDoc = {
      originalName: fileData.originalName.replace(/\.[^/.]+$/, '') + '.' + format,
      cloudinaryPublicId: convertedResult.public_id,
      cloudinaryUrl: convertedResult.secure_url,
      size: convertedResult.bytes,
      mimeType: `image/${format}`,
      uploadedBy: req.user.uid,
      uploaderEmail: req.user.email,
      shareLink: shareLink,
      downloads: 0,
      maxDownloads: 10,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      isConverted: true,
      convertedFrom: fileData.originalName,
      cloudinaryResourceType: 'image'
    };

    const docRef = await db.collection('files').add(convertedFileDoc);

    res.json({
      message: 'Image converted successfully',
      file: {
        id: docRef.id,
        originalName: convertedFileDoc.originalName,
        size: convertedFileDoc.size,
        shareLink: convertedFileDoc.shareLink,
        expiresAt: convertedFileDoc.expiresAt,
        url: convertedResult.secure_url
      }
    });
  } catch (error) {
    console.error('Conversion error:', error);
    res.status(500).json({ message: 'Conversion failed', error: error.message });
  }
});

// Get supported formats
router.get('/formats', (req, res) => {
  res.json({
    image: ['jpeg', 'jpg', 'png', 'webp', 'gif', 'bmp', 'tiff'],
    video: ['mp4', 'webm', 'mov', 'avi'],
    document: ['pdf']
  });
});

module.exports = router;
