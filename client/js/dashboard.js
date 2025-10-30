// Import Firebase
import { initializeApp } from 'https://www.gstatic.com/firebasejs/9.0.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/9.0.0/firebase-auth.js';
import { getDatabase, ref, set, onValue, remove, update } from 'https://www.gstatic.com/firebasejs/9.0.0/firebase-database.js';

// ===== FIREBASE CONFIGURATION =====
const firebaseConfig = {
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const database = getDatabase(app);

// ===== CONFIGURATION =====
const CLOUDINARY_CLOUD_NAME = '';
const BACKEND_URL = 'http://localhost:3000';

let currentUser = null;

// ===== INITIALIZATION =====
document.addEventListener('DOMContentLoaded', () => {
    console.log('🚀 CampusCloud Starting...');
    initAuth();
    initEventListeners();
});

// ===== AUTHENTICATION =====
// ===== AUTHENTICATION - FIXED =====
function initAuth() {
    onAuthStateChanged(auth, (user) => {
        if (user) {
            currentUser = user;
            const displayName = user.displayName || user.email.split('@')[0];
            document.getElementById('userName').textContent = `Welcome, ${displayName}!`;
            console.log('✅ User logged in:', user.email);
            loadUserFiles(user.uid);
        } else {
            console.log('❌ No user, redirecting to login...');
            window.location.replace('login.html');
        }
    });
}

document.getElementById('logoutBtn')?.addEventListener('click', async () => {
    try {
        await signOut(auth);
        console.log('✅ Logged out');
        
        window.location.replace('login.html');
    } catch (error) {
        console.error('Logout error:', error);
        showNotification('Logout failed: ' + error.message, 'error');
    }
});


// ===== UPLOAD TO BACKEND =====
async function uploadToBackend(file) {
    if (!currentUser) {
        showNotification('Please log in to upload files', 'error');
        return;
    }

    showProgress();
    updateProgress(10, 'Preparing upload...');
    
    const formData = new FormData();
    formData.append('file', file);
    
    try {
        updateProgress(30, 'Uploading & scanning with ClamAV...');
        console.log('📤 Uploading:', file.name);
        
        const response = await fetch(`${BACKEND_URL}/api/upload`, {
            method: 'POST',
            body: formData
        });
        
        const result = await response.json();
        
        if (!response.ok) {
            if (result.virus_scan?.is_infected) {
                throw new Error(`VIRUS DETECTED: ${result.virus_scan.viruses.join(', ')}`);
            }
            throw new Error(result.error || 'Upload failed');
        }
        
        updateProgress(80, 'Saving file info...');
        await saveFileToFirebase(result.data, result.data.virus_scan);
        
        updateProgress(100, 'Complete!');
        setTimeout(() => hideProgress(), 1000);
        
        showNotification(`✅ ${file.name} uploaded & scanned clean!`, 'success');
        
    } catch (error) {
        console.error('❌ Upload error:', error);
        showNotification('Upload failed: ' + error.message, 'error');
        hideProgress();
    }
}

// ===== SAVE TO FIREBASE =====
async function saveFileToFirebase(fileInfo, virusScan) {
    if (!currentUser) return;
    
    try {
        const fileId = fileInfo.public_id
            .replace(/\//g, '_')
            .replace(/[^a-zA-Z0-9_-]/g, '_')  
            .replace(/_{2,}/g, '_');         
        
        const fileRef = ref(database, `files/${currentUser.uid}/${fileId}`);
        
        const fileData = {
            fileName: fileInfo.original_filename || 'untitled',
            fileUrl: fileInfo.secure_url,
            publicId: fileInfo.public_id,
            fileType: fileInfo.format || 'unknown',
            resourceType: fileInfo.resource_type || 'raw',
            fileSize: fileInfo.bytes || 0,
            uploadDate: Date.now(),
            expiresAt: Date.now() + (7 * 24 * 60 * 60 * 1000),
            userId: currentUser.uid,
            shareableLink: fileInfo.secure_url,
            virusScan: virusScan || { scanned: false, is_infected: false, viruses: [] },
            summary: null
        };
        
        await set(fileRef, fileData);
        console.log('✅ Saved to Firebase');
        
    } catch (error) {
        console.error('❌ Save error:', error);
        throw error;
    }
}


// ===== LOAD FILES =====
function loadUserFiles(userId) {
    const filesRef = ref(database, `files/${userId}`);
    
    onValue(filesRef, (snapshot) => {
        const filesGrid = document.getElementById('filesGrid');
        const fileSelect = document.getElementById('fileSelect');
        
        filesGrid.innerHTML = '';
        fileSelect.innerHTML = '<option value="">Select a file to convert</option>';
        
        if (!snapshot.exists()) {
            filesGrid.innerHTML = '<p style="text-align: center; color: #999; grid-column: 1/-1; padding: 40px;">📁 No files yet. Upload to get started!</p>';
            return;
        }
        
        snapshot.forEach((childSnapshot) => {
            const fileData = childSnapshot.val();
            addFileCard(fileData);
            addFileToSelect(fileData);
        });
    });
}

// ===== FILE CARD UI =====
function addFileCard(fileData) {
    const template = document.getElementById('fileCardTemplate');
    if (!template) {
        console.error('Template not found!');
        return;
    }
    
    const clone = template.content.cloneNode(true);
    
    const iconMap = {
        'pdf': '📄', 'doc': '📝', 'docx': '📝',
        'xls': '📊', 'xlsx': '📊', 'ppt': '📽️', 'pptx': '📽️',
        'jpg': '🖼️', 'jpeg': '🖼️', 'png': '🖼️', 'gif': '🖼️',
        'mp4': '🎥', 'mov': '🎥', 'avi': '🎥',
        'zip': '📦', 'rar': '📦', 'txt': '📃'
    };
    
    // Set content
    clone.querySelector('.file-icon').textContent = iconMap[fileData.fileType] || '📁';
    clone.querySelector('.file-name').textContent = fileData.fileName;
    
    const sizeInMB = (fileData.fileSize / (1024 * 1024)).toFixed(2);
    const displaySize = fileData.fileSize > 1048576 ? `${sizeInMB} MB` : `${(fileData.fileSize / 1024).toFixed(2)} KB`;
    
    let scanBadge = ' • 🔍 Not Scanned';
    if (fileData.virusScan?.scanned) {
        if (fileData.virusScan.is_infected) {
            scanBadge = ` • ⚠️ VIRUS`;
        } else {
            scanBadge = ` • ✅ Clean (ClamAV)`;
        }
    }
    
    clone.querySelector('.file-details').textContent = 
        `${fileData.fileType.toUpperCase()} • ${displaySize}${scanBadge}`;
    
    const daysLeft = Math.ceil((fileData.expiresAt - Date.now()) / (1000 * 60 * 60 * 24));
    clone.querySelector('.file-expiry').textContent = 
        `Expires in ${daysLeft} days`;
    
    const shareInput = clone.querySelector('.share-input');
    shareInput.value = fileData.shareableLink;
    
    document.getElementById('filesGrid').appendChild(clone);
    
    const cards = document.getElementById('filesGrid').querySelectorAll('.file-card');
    const card = cards[cards.length - 1];
    
    card.querySelector('.copy-link').addEventListener('click', () => {
        navigator.clipboard.writeText(fileData.shareableLink)
            .then(() => showNotification('📋 Link copied!', 'success'))
            .catch(() => showNotification('Failed to copy', 'error'));
    });
    
    
    card.querySelector('.show-qr').addEventListener('click', (e) => {
        e.stopPropagation();
        toggleQRCode(card, fileData.shareableLink);
    });
    
    
    card.querySelector('.scan-virus').addEventListener('click', () => {
        showVirusScanResult(fileData);
    });
    

    card.querySelector('.delete-file').addEventListener('click', () => deleteFile(fileData));
    
    
    card.querySelector('.copy-share-link').addEventListener('click', () => {
        navigator.clipboard.writeText(fileData.shareableLink)
            .then(() => showNotification('📋 Copied!', 'success'))
            .catch(() => showNotification('Failed to copy', 'error'));
    });
    

    if (fileData.fileType === 'pdf') {
        const summaryBtn = document.createElement('button');
        summaryBtn.className = 'btn primary';
        summaryBtn.textContent = '📝 Summarize';
        summaryBtn.addEventListener('click', () => generateSummary(fileData));
        card.querySelector('.file-actions').appendChild(summaryBtn);
    }
}


// ===== QR CODE GENERATION =====
function toggleQRCode(cardElement, url) {
    const shareSection = cardElement.querySelector('.share-section');
    const qrCodeDiv = cardElement.querySelector('.qr-code');
    
    if (!shareSection || !qrCodeDiv) {
        alert('QR feature not available');
        return;
    }
    
    if (shareSection.style.display === 'block') {
        shareSection.style.display = 'none';
    } else {
        shareSection.style.display = 'block';
        
        // Clear previous content
        qrCodeDiv.innerHTML = '';
        
        // Title
        const title = document.createElement('p');
        title.style.cssText = 'margin: 10px 0; font-weight: 600; color: #667eea; text-align: center;';
        title.textContent = '📱 Scan to Download';
        qrCodeDiv.appendChild(title);
        
        // QR Image
        const qrImg = document.createElement('img');
        qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(url)}`;
        qrImg.alt = 'QR Code';
        qrImg.style.cssText = `
            width: 150px; 
            height: 150px; 
            border: 3px solid #667eea; 
            border-radius: 8px; 
            padding: 10px; 
            background: white; 
            display: block; 
            margin: 10px auto;
            box-shadow: 0 2px 8px rgba(0,0,0,0.1);
        `;
        
        qrImg.onload = () => {
            console.log('✅ QR loaded');
        
            shareSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        };
        
        qrImg.onerror = () => {
            qrCodeDiv.innerHTML = '<p style="color: red;">❌ QR failed</p>';
        };
        
        qrCodeDiv.appendChild(qrImg);
        
        // Download Button
        const downloadBtn = document.createElement('button');
        downloadBtn.className = 'btn secondary';
        downloadBtn.textContent = '💾 Download QR';
        downloadBtn.style.cssText = 'margin-top: 10px; width: 100%;';
        downloadBtn.onclick = (e) => {
            e.stopPropagation();
            const link = document.createElement('a');
            link.href = qrImg.src;
            link.download = 'qr-code.png';
            link.click();
            showNotification('📥 Downloaded!', 'success');
        };
        qrCodeDiv.appendChild(downloadBtn);
    }
}

// ===== VIRUS SCAN RESULT =====
function showVirusScanResult(fileData) {
    const scan = fileData.virusScan;
    
    if (!scan || !scan.scanned) {
        alert('⚠️ File Not Scanned\n\nVirus scanning was not completed.');
        return;
    }
    
    if (scan.is_infected) {
        const virusList = scan.viruses.join('\n');
        alert(`⚠️ VIRUS DETECTED!\n\nScanner: ${scan.scanner}\n\nViruses:\n${virusList}\n\n⚠️ DO NOT DOWNLOAD!`);
    } else {
        alert(`✅ File is Clean\n\nScanner: ${scan.scanner}\nSignatures: 2M+\n\nSafe to download.`);
    }
}

// ===== IMPROVED DOCUMENT SUMMARIZATION =====
async function generateSummary(fileData) {
    if (fileData.summary) {
        showSummaryModal(fileData.fileName, fileData.summary);
        return;
    }
    
    if (fileData.fileType !== 'pdf') {
        alert('Summarization is only available for PDF files.');
        return;
    }
    
    showNotification('🤖 Generating AI summary... This may take 30-45 seconds', 'info');
    
    try {
        const response = await fetch(`${BACKEND_URL}/api/summarize`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileUrl: fileData.fileUrl })
        });
        
        if (!response.ok) throw new Error('Summarization failed');
        
        const result = await response.json();
        
        const summary = `📄 AI-Generated Document Summary
${'━'.repeat(60)}

${result.summary}

${'━'.repeat(60)}

📊 Document Analysis:
━━━━━━━━━━━━━━━━━━━━━
• Pages: ${result.pages || 'N/A'}
• Words Processed: ${result.wordCount.toLocaleString()}
• Characters: ${result.charactersProcessed.toLocaleString()}
• Method: ${result.method || 'AI Abstractive'}
• Model: Facebook BART-Large-CNN


📁 Original Document:
━━━━━━━━━━━━━━━━━━━━━
• File: ${fileData.fileName}
• Size: ${(fileData.fileSize / 1024).toFixed(2)} KB
• Type: ${fileData.fileType.toUpperCase()}

💡 Note: This is an AI-generated summary. For complete details, please refer to the original document.`;
        
        // Save summary to Firebase
        const fileId = fileData.publicId
            .replace(/\//g, '_')
            .replace(/[^a-zA-Z0-9_-]/g, '_')
            .replace(/_{2,}/g, '_');
        const fileRef = ref(database, `files/${currentUser.uid}/${fileId}`);
        await update(fileRef, { summary: summary });
        
        showSummaryModal(fileData.fileName, summary);
        showNotification('✅ Summary generated successfully!', 'success');
        
    } catch (error) {
        console.error('Summarization error:', error);
        showNotification('❌ Summarization failed: ' + error.message, 'error');
    }
}

function showSummaryModal(fileName, summary) {
    const modal = document.createElement('div');
    modal.className = 'modal';
    modal.innerHTML = `
        <div class="modal-content" style="max-width: 800px;">
            <h2 style="color: #667eea; margin-bottom: 20px;">📝 Document Summary</h2>
            <div style="
                white-space: pre-wrap; 
                line-height: 1.8; 
                margin: 20px 0; 
                color: #1f2937; 
                font-family: 'Segoe UI', system-ui, sans-serif;
                background: #f9fafb; 
                padding: 25px; 
                border-radius: 12px; 
                max-height: 500px; 
                overflow-y: auto;
                border: 2px solid #e5e7eb;
                box-shadow: inset 0 2px 4px rgba(0,0,0,0.05);
            ">
${summary}
            </div>
            <div style="display: flex; gap: 10px; margin-top: 20px;">
                <button onclick="this.closest('.modal').remove()" class="btn primary" style="flex: 1;">Close</button>
                <button onclick="navigator.clipboard.writeText(\`${summary.replace(/`/g, '\\`')}\`).then(() => alert('📋 Summary copied!'))" class="btn secondary" style="flex: 1;">📋 Copy Summary</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.remove();
    });
}

// ===== FILE ACTIONS =====
async function deleteFile(fileData) {
    if (!confirm(`Delete "${fileData.fileName}"?`)) return;
    
    try {
        
        const fileId = fileData.publicId
            .replace(/\//g, '_')
            .replace(/[^a-zA-Z0-9_-]/g, '_')
            .replace(/_{2,}/g, '_');
        
        console.log('Deleting file with ID:', fileId);
        
        const fileRef = ref(database, `files/${currentUser.uid}/${fileId}`);
        await remove(fileRef);
        
        showNotification('🗑️ File deleted successfully', 'success');
    } catch (error) {
        console.error('Delete error:', error);
        showNotification('❌ Delete failed: ' + error.message, 'error');
    }
}


// ===== FILE CONVERTER =====
function addFileToSelect(fileData) {
    const fileSelect = document.getElementById('fileSelect');
    const option = document.createElement('option');
    option.value = fileData.publicId;
    option.textContent = fileData.fileName;
    option.dataset.type = fileData.fileType;
    fileSelect.appendChild(option);
}

// ===== FILE CONVERTER - IMPROVED =====
document.getElementById('fileSelect')?.addEventListener('change', (e) => {
    const selectedOption = e.target.selectedOptions[0];
    const formatSelect = document.getElementById('formatSelect');
    const convertBtn = document.getElementById('convertBtn');
    
    if (!selectedOption || !selectedOption.value) {
        formatSelect.innerHTML = '<option value="">Select format</option>';
        convertBtn.disabled = true;
        return;
    }
    
    const fileType = selectedOption.dataset.type.toLowerCase();
    formatSelect.innerHTML = '<option value="">Select format</option>';
    
    // Image conversions
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'].includes(fileType)) {
        const imageFormats = [
            { value: 'png', label: 'PNG (High Quality)' },
            { value: 'jpg', label: 'JPG (Compressed)' },
            { value: 'webp', label: 'WebP (Modern, Small)' },
            { value: 'gif', label: 'GIF (Animated)' },
            { value: 'bmp', label: 'BMP (Uncompressed)' },
            { value: 'avif', label: 'AVIF (Next-gen)' },
            { value: 'ico', label: 'ICO (Icon)' }
        ];
        
        imageFormats.forEach(format => {
            if (format.value !== fileType) {
                formatSelect.appendChild(new Option(format.label, format.value));
            }
        });
    }
    
    // PDF conversions
    else if (fileType === 'pdf') {
        const pdfFormats = [
            { value: 'jpg', label: 'JPG (First Page)' },
            { value: 'png', label: 'PNG (First Page)' },
            { value: 'jpg-all', label: 'JPG (All Pages - ZIP)' },
            { value: 'png-all', label: 'PNG (All Pages - ZIP)' }
        ];
        
        pdfFormats.forEach(format => {
            formatSelect.appendChild(new Option(format.label, format.value));
        });
    }
    
    // Video conversions
    else if (['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(fileType)) {
        const videoFormats = [
            { value: 'mp4', label: 'MP4 (Universal)' },
            { value: 'webm', label: 'WebM (Web)' },
            { value: 'gif', label: 'GIF (First 3 seconds)' },
            { value: 'jpg', label: 'JPG (Thumbnail)' }
        ];
        
        videoFormats.forEach(format => {
            if (format.value !== fileType) {
                formatSelect.appendChild(new Option(format.label, format.value));
            }
        });
    }
    
    // Audio conversions
    else if (['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(fileType)) {
        const audioFormats = [
            { value: 'mp3', label: 'MP3 (Universal)' },
            { value: 'wav', label: 'WAV (Lossless)' },
            { value: 'ogg', label: 'OGG (Open Format)' },
            { value: 'm4a', label: 'M4A (AAC)' }
        ];
        
        audioFormats.forEach(format => {
            if (format.value !== fileType) {
                formatSelect.appendChild(new Option(format.label, format.value));
            }
        });
    }
    
    // Document conversions
    else if (['doc', 'docx', 'txt', 'rtf'].includes(fileType)) {
        const docFormats = [
            { value: 'pdf', label: 'PDF (Portable)' },
            { value: 'txt', label: 'TXT (Plain Text)' },
            { value: 'jpg', label: 'JPG (Image)' }
        ];
        
        docFormats.forEach(format => {
            if (format.value !== fileType) {
                formatSelect.appendChild(new Option(format.label, format.value));
            }
        });
    }
    
    // Spreadsheet conversions
    else if (['xls', 'xlsx', 'csv'].includes(fileType)) {
        const sheetFormats = [
            { value: 'pdf', label: 'PDF (Portable)' },
            { value: 'csv', label: 'CSV (Data)' },
            { value: 'jpg', label: 'JPG (Image)' }
        ];
        
        sheetFormats.forEach(format => {
            if (format.value !== fileType) {
                formatSelect.appendChild(new Option(format.label, format.value));
            }
        });
    }
    
    // Presentation conversions
    else if (['ppt', 'pptx'].includes(fileType)) {
        const presentFormats = [
            { value: 'pdf', label: 'PDF (Portable)' },
            { value: 'jpg', label: 'JPG (First Slide)' },
            { value: 'jpg-all', label: 'JPG (All Slides - ZIP)' }
        ];
        
        presentFormats.forEach(format => {
            formatSelect.appendChild(new Option(format.label, format.value));
        });
    }
    
    else {
        formatSelect.innerHTML = '<option value="">No conversions available</option>';
    }
    
    convertBtn.disabled = false;
});

document.getElementById('convertBtn')?.addEventListener('click', async () => {
    const fileSelect = document.getElementById('fileSelect');
    const formatSelect = document.getElementById('formatSelect');
    
    const selectedFile = fileSelect.selectedOptions[0];
    const newFormat = formatSelect.value;
    
    if (!selectedFile || !newFormat) {
        showNotification('⚠️ Select file and format', 'error');
        return;
    }
    
    const publicId = selectedFile.value;
    const fileType = selectedFile.dataset.type.toLowerCase();
    const fileName = selectedFile.textContent;
    
    showNotification('🔄 Converting... Please wait', 'info');
    
    try {
        let convertedUrl;
        
        
        if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'].includes(fileType)) {
           
            let quality = 'auto:good';
            if (newFormat === 'jpg') quality = 'auto:best';
            
            convertedUrl = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/q_${quality},f_${newFormat}/${publicId}.${newFormat}`;
        }
        
        
        else if (fileType === 'pdf') {
            if (newFormat.includes('-all')) {

                const baseFormat = newFormat.split('-')[0];
                showNotification('📦 Converting all pages... Downloading ZIP', 'info');
                convertedUrl = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/pg_1-999,f_${baseFormat}/${publicId}.zip`;
            } else {
                convertedUrl = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/pg_1,f_${newFormat}/${publicId}.${newFormat}`;
            }
        }
        

        else if (['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(fileType)) {
            if (newFormat === 'gif') {
                convertedUrl = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/video/upload/du_3,f_gif,w_480/${publicId}.gif`;
            } else if (newFormat === 'jpg') {
                convertedUrl = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/video/upload/so_0,f_jpg/${publicId}.jpg`;
            } else {
                convertedUrl = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/video/upload/f_${newFormat}/${publicId}.${newFormat}`;
            }
        }
        
        else if (['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(fileType)) {
            convertedUrl = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/video/upload/f_${newFormat}/${publicId}.${newFormat}`;
        }
        
        else if (['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'].includes(fileType)) {
            if (newFormat === 'pdf') {
                convertedUrl = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/f_pdf/${publicId}.pdf`;
            } else if (newFormat === 'jpg') {
                convertedUrl = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/pg_1,f_jpg/${publicId}.jpg`;
            } else if (newFormat === 'jpg-all') {
                convertedUrl = `https://res.cloudinary.com/${CLOUDINARY_CLOUD_NAME}/image/upload/pg_1-999,f_jpg/${publicId}.zip`;
            }
        }
        
        if (!convertedUrl) {
            throw new Error('Conversion not supported');
        }

        window.open(convertedUrl, '_blank');
        

        const link = document.createElement('a');
        link.href = convertedUrl;
        link.download = `${fileName.split('.')[0]}_converted.${newFormat.replace('-all', '')}`;
        link.click();
        
        showNotification(`✅ Converted to ${newFormat.toUpperCase()}!`, 'success');
        
    } catch (error) {
        console.error('Conversion error:', error);
        showNotification('❌ Conversion failed: ' + error.message, 'error');
    }
});


// ===== UTILITIES =====
function showProgress() {
    document.getElementById('uploadProgress').style.display = 'block';
}

function hideProgress() {
    document.getElementById('uploadProgress').style.display = 'none';
}

function updateProgress(percent, text) {
    document.getElementById('progressFill').style.width = `${percent}%`;
    document.getElementById('progressText').textContent = text;
}

function showNotification(message, type = 'info') {
    const notification = document.getElementById('notification');
    if (!notification) return;
    notification.textContent = message;
    notification.className = `notification ${type} show`;
    setTimeout(() => notification.classList.remove('show'), 5000);
}

// ===== EVENT LISTENERS =====
function initEventListeners() {
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.style.display = 'none';
    fileInput.multiple = true;
    
    fileInput.addEventListener('change', async (e) => {
        const files = Array.from(e.target.files);
        for (const file of files) {
            await uploadToBackend(file);
        }
        fileInput.value = '';
    });
    
    document.body.appendChild(fileInput);
    
    document.getElementById('uploadWidget')?.addEventListener('click', () => {
        if (!currentUser) {
            showNotification('Please log in', 'error');
            return;
        }
        fileInput.click();
    });
    
    document.getElementById('uploadArea')?.addEventListener('click', (e) => {
        if (e.target.id !== 'uploadWidget' && e.target.tagName !== 'BUTTON') {
            fileInput.click();
        }
    });
    
    const uploadArea = document.getElementById('uploadArea');
    if (uploadArea) {
        uploadArea.addEventListener('dragover', (e) => {
            e.preventDefault();
            uploadArea.style.borderColor = '#667eea';
            uploadArea.style.background = '#f0f4ff';
        });
        
        uploadArea.addEventListener('dragleave', () => {
            uploadArea.style.borderColor = '';
            uploadArea.style.background = '';
        });
        
        uploadArea.addEventListener('drop', async (e) => {
            e.preventDefault();
            uploadArea.style.borderColor = '';
            uploadArea.style.background = '';
            
            if (!currentUser) {
                showNotification('Please log in', 'error');
                return;
            }
            
            const files = Array.from(e.dataTransfer.files);
            for (const file of files) {
                await uploadToBackend(file);
            }
        });
    }
}

console.log('✅ Dashboard.js loaded');
