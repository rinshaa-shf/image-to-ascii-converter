/*
 * Image to ASCII Art Converter - Frontend JavaScript
 * --------------------------------------------------
 * Handles:
 * 1. Picking or dragging & dropping an image file.
 * 2. Validating the file and showing a local preview.
 * 3. Sending the image to Flask via the Fetch API.
 * 4. Rendering the returned ASCII art.
 * 5. Copying, downloading (.txt), and resetting the converter.
 */

// Grab references to all interactive HTML elements.
const dropZone = document.getElementById("dropZone");
const fileInput = document.getElementById("fileInput");
const browseBtn = document.getElementById("browseBtn");
const changeBtn = document.getElementById("changeBtn");

const dropPrompt = document.getElementById("dropPrompt");
const previewContainer = document.getElementById("previewContainer");
const previewImage = document.getElementById("previewImage");
const previewFilename = document.getElementById("previewFilename");
const fileMeta = document.getElementById("fileMeta");

const convertBtn = document.getElementById("convertBtn");
const resetBtn = document.getElementById("resetBtn");
const statusMessage = document.getElementById("statusMessage");

const outputFrame = document.getElementById("outputFrame");
const outputPlaceholder = document.getElementById("outputPlaceholder");
const asciiOutput = document.getElementById("asciiOutput");
const outputMeta = document.getElementById("outputMeta");

const copyBtn = document.getElementById("copyBtn");
const downloadBtn = document.getElementById("downloadBtn");

// Allowed file extensions and maximum file size (10 MB, matching app.py).
const ALLOWED_EXTENSIONS = ["jpg", "jpeg", "png", "webp"];
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

// Simple application state stored in memory while the page is open.
let selectedFile = null;
let generatedAscii = "";
let downloadFilename = "ascii-art.txt";

/* ==========================================================================
   Helper Functions
   ========================================================================== */

/**
 * Show a status, loading, or error message below the converter buttons.
 */
function setStatus(message, type = "") {
  statusMessage.textContent = message;
  statusMessage.className = "status-message";

  if (type === "error") {
    statusMessage.classList.add("is-error");
  } else if (type === "loading") {
    statusMessage.classList.add("is-loading");
  }
}

/**
 * Format a file size in bytes into a human-readable string (KB or MB).
 */
function formatFileSize(bytes) {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Check whether the selected file has a supported extension and size.
 * The Flask backend also validates the file again for security.
 */
function validateFile(file) {
  if (!file) {
    return "Please choose an image file.";
  }

  const nameParts = file.name.split(".");
  const extension = nameParts.length > 1 ? nameParts.pop().toLowerCase() : "";

  if (!ALLOWED_EXTENSIONS.includes(extension)) {
    return "Unsupported file type. Please upload a JPG, JPEG, PNG, or WEBP image.";
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return "File is too large. Please upload an image under 10 MB.";
  }

  return null;
}

/**
 * Display the selected image as a preview using the browser's FileReader API.
 */
function showPreview(file) {
  const reader = new FileReader();

  reader.onload = function (event) {
    previewImage.src = event.target.result;
    previewFilename.textContent = file.name;
    fileMeta.textContent = formatFileSize(file.size);

    dropPrompt.hidden = true;
    previewContainer.hidden = false;

    convertBtn.disabled = false;
    resetBtn.disabled = false;
  };

  reader.onerror = function () {
    setStatus("Could not preview the selected image. Please try another file.", "error");
  };

  reader.readAsDataURL(file);
}

/**
 * Clear only the ASCII output area while keeping or clearing the input.
 */
function clearOutput() {
  generatedAscii = "";
  downloadFilename = "ascii-art.txt";

  asciiOutput.textContent = "";
  asciiOutput.hidden = true;
  outputPlaceholder.hidden = false;
  outputFrame.classList.remove("has-art");
  outputMeta.textContent = "WAITING FOR IMAGE";

  copyBtn.disabled = true;
  downloadBtn.disabled = true;
  copyBtn.textContent = "Copy ASCII";
}

/**
 * Handle a new file chosen via the file picker or dropped onto the drop zone.
 */
function handleFileSelection(file) {
  const errorMessage = validateFile(file);

  if (errorMessage) {
    setStatus(errorMessage, "error");
    return;
  }

  selectedFile = file;
  setStatus("");
  clearOutput();
  showPreview(file);
}

/* ==========================================================================
   Core Features: Convert, Copy, Download, Reset
   ========================================================================== */

/**
 * Upload the selected image to the Flask API and render the returned ASCII art.
 */
async function convertImageToAscii() {
  if (!selectedFile) {
    setStatus("Please upload an image before converting.", "error");
    return;
  }

  // Package the image file into FormData (multipart/form-data).
  const formData = new FormData();
  formData.append("image", selectedFile);

  // Switch the UI into a loading state while waiting for Flask.
  convertBtn.disabled = true;
  convertBtn.textContent = "Converting...";
  outputMeta.textContent = "PROCESSING...";
  setStatus("Processing image on the server...", "loading");

  try {
    const response = await fetch("/api/convert", {
      method: "POST",
      body: formData,
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Conversion failed. Please try again.");
    }

    // Store and display the returned ASCII art.
    generatedAscii = data.ascii;
    downloadFilename = data.filename || "ascii-art.txt";

    asciiOutput.textContent = generatedAscii;
    asciiOutput.hidden = false;
    outputPlaceholder.hidden = true;
    outputFrame.classList.add("has-art");
    outputMeta.textContent = `${data.width} × ${data.height} CHARS`;

    copyBtn.disabled = false;
    downloadBtn.disabled = false;
    setStatus("Done. Your ASCII art is ready.");
  } catch (error) {
    outputMeta.textContent = "ERROR";
    setStatus(error.message || "Could not reach the server. Is Flask running?", "error");
  } finally {
    // Restore the Convert button regardless of success or failure.
    convertBtn.textContent = "Convert to ASCII";
    convertBtn.disabled = !selectedFile;
  }
}

/**
 * Copy the generated ASCII art to the user's clipboard.
 */
async function copyAsciiToClipboard() {
  if (!generatedAscii) {
    return;
  }

  try {
    await navigator.clipboard.writeText(generatedAscii);
    showCopiedFeedback();
  } catch (_error) {
    // Fallback for browsers or contexts where navigator.clipboard is restricted.
    const tempTextarea = document.createElement("textarea");
    tempTextarea.value = generatedAscii;
    tempTextarea.style.position = "fixed";
    tempTextarea.style.opacity = "0";
    document.body.appendChild(tempTextarea);
    tempTextarea.select();

    const succeeded = document.execCommand("copy");
    document.body.removeChild(tempTextarea);

    if (succeeded) {
      showCopiedFeedback();
    } else {
      setStatus("Could not copy automatically. Please select and copy manually.", "error");
    }
  }
}

/**
 * Briefly change the Copy button text so the user knows copying worked.
 */
function showCopiedFeedback() {
  copyBtn.textContent = "Copied!";
  setStatus("ASCII art copied to clipboard.");

  setTimeout(function () {
    if (generatedAscii) {
      copyBtn.textContent = "Copy ASCII";
    }
  }, 1600);
}

/**
 * Download the generated ASCII art as a plain .txt file.
 */
function downloadAsciiAsTxt() {
  if (!generatedAscii) {
    return;
  }

  // Wrap the text in a Blob so the browser can save it as a file.
  const textBlob = new Blob([generatedAscii], { type: "text/plain;charset=utf-8" });
  const blobUrl = URL.createObjectURL(textBlob);

  // Create a temporary download link, click it, and then clean it up.
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = downloadFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  URL.revokeObjectURL(blobUrl);
  setStatus(`Downloaded ${downloadFilename}.`);
}

/**
 * Clear the selected image, preview, output, and status messages.
 */
function resetConverter() {
  selectedFile = null;
  fileInput.value = "";
  previewImage.src = "";
  previewFilename.textContent = "";
  fileMeta.textContent = "JPG, PNG, WEBP";

  previewContainer.hidden = true;
  dropPrompt.hidden = false;

  convertBtn.disabled = true;
  resetBtn.disabled = true;

  clearOutput();
  setStatus("");
}

/* ==========================================================================
   Event Listeners
   ========================================================================== */

// Open the native file dialog when clicking Browse or Replace.
browseBtn.addEventListener("click", function (event) {
  event.stopPropagation();
  fileInput.click();
});

changeBtn.addEventListener("click", function (event) {
  event.stopPropagation();
  fileInput.click();
});

// Also allow clicking the empty drop zone area or pressing Enter/Space.
dropZone.addEventListener("click", function () {
  if (!selectedFile) {
    fileInput.click();
  }
});

dropZone.addEventListener("keydown", function (event) {
  if (event.target === dropZone && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    fileInput.click();
  }
});

// Handle standard file selection through the file input.
fileInput.addEventListener("change", function (event) {
  const file = event.target.files[0];
  if (file) {
    handleFileSelection(file);
  }
});

// Highlight the drop zone when dragging a file over it.
["dragenter", "dragover"].forEach(function (eventName) {
  dropZone.addEventListener(eventName, function (event) {
    event.preventDefault();
    event.stopPropagation();
    dropZone.classList.add("is-dragging");
  });
});

// Remove the highlight when leaving the drop zone or after dropping.
["dragleave", "drop"].forEach(function (eventName) {
  dropZone.addEventListener(eventName, function (event) {
    event.preventDefault();
    event.stopPropagation();
    dropZone.classList.remove("is-dragging");
  });
});

// Handle files dropped onto the drop zone.
dropZone.addEventListener("drop", function (event) {
  const droppedFiles = event.dataTransfer.files;
  if (droppedFiles && droppedFiles.length > 0) {
    handleFileSelection(droppedFiles[0]);
  }
});

// Action buttons.
convertBtn.addEventListener("click", convertImageToAscii);
copyBtn.addEventListener("click", copyAsciiToClipboard);
downloadBtn.addEventListener("click", downloadAsciiAsTxt);
resetBtn.addEventListener("click", resetConverter);
