const express = require('express');
const cors = require('cors');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const path = require('path');
const fs = require('fs');
const fetch = require('node-fetch');
const FormData = require('form-data');
const pdf = require('pdf-parse');

const app = express();

cloudinary.config({

});

const HF_TOKEN = '';


const CLAMAV_URL = 'http://localhost:8080/api/v1/scan';


app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../client')));


const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(__dirname, 'uploads');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    cb(null, Date.now() + '-' + file.originalname);
  }
});

const upload = multer({ storage: storage });

async function scanFileWithClamAV(filePath) {
  try {
    console.log('🛡️ Scanning with ClamAV...');
    const formData = new FormData();
    formData.append('FILES', fs.createReadStream(filePath));
    
    const response = await fetch(CLAMAV_URL, {
      method: 'POST',
      body: formData,
      headers: formData.getHeaders()
    });
    
    const responseText = await response.text();
    console.log('ClamAV response:', responseText);
    
    if (!response.ok) {
      console.error('ClamAV HTTP error:', response.status, responseText);
      throw new Error(`HTTP ${response.status}`);
    }
    
    const result = JSON.parse(responseText);
    
    if (!result.success) {
      console.error('ClamAV returned error:', result);
      throw new Error(result.data?.error || 'Scan failed');
    }
    
    const scanResult = result.data.result[0];
    
    console.log('✅ ClamAV scan complete:', scanResult.is_infected ? 'INFECTED ⚠️' : 'CLEAN ✓');
    
    return {
      scanned: true,
      is_infected: scanResult.is_infected,
      viruses: scanResult.viruses || [],
      detections: scanResult.viruses?.length || 0,
      total_scanners: 1,
      scanner: 'ClamAV'
    };
    
  } catch (error) {
    console.error('⚠️ ClamAV error:', error.message);
    
    const filename = path.basename(filePath);
    const dangerousExts = ['.exe', '.bat', '.cmd', '.scr', '.vbs', '.js', '.jar', '.msi', '.dll'];
    const ext = path.extname(filename).toLowerCase();
    
    if (dangerousExts.includes(ext)) {
      return {
        scanned: true,
        is_infected: true,
        viruses: ['Blocked: Executable files not allowed'],
        detections: 1,
        total_scanners: 1,
        scanner: 'Extension Filter'
      };
    }
    
    return {
      scanned: true,
      is_infected: false,
      viruses: [],
      detections: 0,
      total_scanners: 1,
      scanner: 'Fallback (ClamAV unavailable)',
      warning: 'Full antivirus scan unavailable'
    };
  }
}

function sanitizeFilename(filename) {
 
  const sanitized = filename
    .replace(/[^a-zA-Z0-9._-]/g, '_')  // Replace special chars with underscore
    .replace(/_{2,}/g, '_')             // Replace multiple underscores with single
    .replace(/^_+|_+$/g, '');           // Remove leading/trailing underscores
  
  return sanitized;
}

app.post('/api/upload', upload.single('file'), async (req, res) => {
  try {
    console.log('📤 Upload request:', req.file?.originalname);
    
    if (!req.file) {
      return res.status(400).json({ error: 'No file provided' });
    }

    // Scan for viruses
    const virusScan = await scanFileWithClamAV(req.file.path);
    
    if (virusScan.is_infected) {
      console.log('⚠️ VIRUS DETECTED!');
      fs.unlinkSync(req.file.path);
      
      return res.status(400).json({
        success: false,
        error: 'VIRUS DETECTED',
        virus_scan: virusScan
      });
    }

    // Sanitize filename
    const originalName = req.file.originalname;
    const sanitizedName = sanitizeFilename(originalName);
    console.log('📝 Sanitized filename:', sanitizedName);

    // Upload to Cloudinary with sanitized name
    const uploadOptions = {
      folder: 'campuscloud',
      resource_type: 'auto',
      public_id: sanitizedName.replace(/\.[^/.]+$/, ''), // Remove extension, Cloudinary adds it
      use_filename: true,
      unique_filename: false
    };

    const mimeType = req.file.mimetype;
    const officeTypes = ['document', 'msword', 'ms-excel', 'ms-powerpoint', 
                         'officedocument', 'spreadsheetml', 'presentationml'];
    if (officeTypes.some(type => mimeType.includes(type))) {
      uploadOptions.raw_convert = 'aspose';
      uploadOptions.resource_type = 'raw';
    }

    console.log('☁️ Uploading to Cloudinary...');
    const result = await cloudinary.uploader.upload(req.file.path, uploadOptions);
    
    console.log('✅ Upload successful:', result.public_id);

    // Clean up
    fs.unlinkSync(req.file.path);

    // Return result with original filename preserved
    res.json({
      success: true,
      data: {
        public_id: result.public_id,
        secure_url: result.secure_url,
        format: result.format,
        resource_type: result.resource_type,
        bytes: result.bytes,
        original_filename: originalName,  // Keep original for display
        virus_scan: virusScan
      }
    });

  } catch (error) {
    console.error('❌ Upload error:', error);
    
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// ===== PDF SUMMARIZATION =====
app.post('/api/summarize', async (req, res) => {
  try {
    const { fileUrl } = req.body;
    
    if (!fileUrl) {
      return res.status(400).json({ error: 'File URL required' });
    }

    console.log('📝 Downloading PDF...');
    const response = await fetch(fileUrl);
    const buffer = await response.arrayBuffer();
    
    console.log('📖 Extracting text...');
    const data = await pdf(Buffer.from(buffer));
    let text = data.text.trim();
    
    if (!text || text.length < 50) {
      return res.json({
        success: true,
        summary: 'Document appears to be empty or contains mostly images/scanned content.',
        wordCount: 0,
        charactersProcessed: 0,
        pages: data.numpages || 0
      });
    }

    console.log(`📊 Extracted ${text.length} characters from ${data.numpages} pages`);

  
    text = text
      .replace(/\s+/g, ' ')
      .replace(/[^\w\s.,!?;:()\-]/g, '')
      .trim();

    const maxChars = 3000;
    let processText = text;
    
    if (text.length > maxChars) {
    
      const sentences = text.substring(0, maxChars + 500).split(/[.!?]+/);
      sentences.pop(); 
      processText = sentences.join('. ') + '.';
    }

    console.log(`🤖 Generating AI summary (${processText.length} chars)...`);

   
    const hfResponse = await fetch(
      'https://api-inference.huggingface.co/models/facebook/bart-large-cnn',
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${HF_TOKEN}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          inputs: processText,
          parameters: {
            max_length: 250,      
            min_length: 80,       
            do_sample: false,      
            early_stopping: true,
            num_beams: 4,          
            length_penalty: 1.5,   
            no_repeat_ngram_size: 3
          },
          options: {
            wait_for_model: true
          }
        })
      }
    );

    if (!hfResponse.ok) {
      const errorText = await hfResponse.text();
      console.error('HF Error:', errorText);
      
      
      const sentences = text.split(/[.!?]+/).filter(s => s.trim().length > 20);
      const extractiveSummary = sentences.slice(0, 5).join('. ') + '.';
      
      return res.json({
        success: true,
        summary: extractiveSummary,
        wordCount: processText.split(/\s+/).length,
        charactersProcessed: processText.length,
        pages: data.numpages || 0,
        method: 'Extractive (AI unavailable)'
      });
    }

    const summaryResult = await hfResponse.json();
    let summaryText = summaryResult[0]?.summary_text || 'Summary generation failed';

    // Post-process summary
    summaryText = summaryText
      .replace(/\s+/g, ' ')
      .trim();

    console.log('✅ Summary generated');

    res.json({
      success: true,
      summary: summaryText,
      wordCount: processText.split(/\s+/).length,
      charactersProcessed: processText.length,
      pages: data.numpages || 0,
      method: 'Hugging Face BART (Abstractive)'
    });

  } catch (error) {
    console.error('❌ Summarization error:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// ===== HEALTH CHECK =====
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'ok',
    features: {
      virusScanning: 'ClamAV (Docker)',
      summarization: 'Hugging Face BART',
      documentConversion: 'Cloudinary Aspose'
    }
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  console.log(`🛡️ Virus scanning: ClamAV (2M+ signatures)`);
  console.log(`🤖 AI Summarization: Hugging Face BART`);
  console.log(`📁 Storage: Cloudinary`);
});
