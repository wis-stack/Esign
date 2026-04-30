const statusBadge = document.getElementById("statusBadge");
const statusCaption = document.getElementById("statusCaption");
const statusBanner = document.getElementById("statusBanner");
const pdfPages = document.getElementById("pdfPages");
const pdfPageFrame = document.getElementById("pdfPageFrame");
const pdfRenderCanvas = document.getElementById("pdfRenderCanvas");
const pdfFallback = document.getElementById("pdfFallback");
const extraPdfPages = document.getElementById("extraPdfPages");
const signAreaShell = document.getElementById("signAreaShell");
const signatureCanvas = document.getElementById("signatureCanvas");
const downloadBtn = document.getElementById("downloadBtn");
const rejectBtn = document.getElementById("rejectBtn");
const editToggleBtn = document.getElementById("editToggleBtn");
const submitBtn = document.getElementById("submitBtn");
const rejectModal = document.getElementById("rejectModal");
const rejectReason = document.getElementById("rejectReason");
const rejectCloseBtn = document.getElementById("rejectCloseBtn");
const cancelRejectBtn = document.getElementById("cancelRejectBtn");
const confirmRejectBtn = document.getElementById("confirmRejectBtn");
const successModal = document.getElementById("successModal");
const successCloseBtn = document.getElementById("successCloseBtn");
const successOkBtn = document.getElementById("successOkBtn");
const signatureToolbar = document.getElementById("signatureToolbar");
const penToolBtn = document.getElementById("penToolBtn");
const eraserToolBtn = document.getElementById("eraserToolBtn");
const undoBtn = document.getElementById("undoBtn");
const clearBtn = document.getElementById("clearBtn");
const doneBtn = document.getElementById("doneBtn");

const ctx = signatureCanvas.getContext("2d");
const originalDownloadLabel = downloadBtn.textContent;

let documentState = "pending";
let editMode = false;
let currentTool = "pen";
let drawing = false;
let activeStroke = null;
let strokes = [];
let pdfRenderTask = null;
let pdfDocProxy = null;
let resizeFrame = null;

const SIGNATURE_BOX = {
  widthRatio: 0.305,
  heightRatio: 0.099,
  rightRatio: 0.043,
  bottomRatio: 0.037,
  minMargin: 20,
  toolbarOffset: 64,
};

function base64ToUint8Array(base64) {
  const binaryString = window.atob(base64);
  const length = binaryString.length;
  const bytes = new Uint8Array(length);

  for (let index = 0; index < length; index += 1) {
    bytes[index] = binaryString.charCodeAt(index);
  }

  return bytes;
}

function downloadBlob(blob, filename) {
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(blobUrl);
}

function positionSignatureArea() {
  const frameWidth = pdfPageFrame.clientWidth;
  const frameHeight = pdfPageFrame.clientHeight;
  const maxWidth = Math.max(180, frameWidth - SIGNATURE_BOX.minMargin * 2);
  const maxHeight = Math.max(100, frameHeight - SIGNATURE_BOX.minMargin * 2);
  const signWidth = Math.min(frameWidth * SIGNATURE_BOX.widthRatio, maxWidth);
  const signHeight = Math.min(frameHeight * SIGNATURE_BOX.heightRatio, maxHeight);
  const signLeft = Math.max(
    SIGNATURE_BOX.minMargin,
    frameWidth - frameWidth * SIGNATURE_BOX.rightRatio - signWidth
  );
  const signTop = Math.max(
    SIGNATURE_BOX.minMargin,
    frameHeight - frameHeight * SIGNATURE_BOX.bottomRatio - signHeight
  );

  signAreaShell.style.left = `${signLeft}px`;
  signAreaShell.style.top = `${signTop}px`;
  signAreaShell.style.width = `${signWidth}px`;
  signAreaShell.style.height = `${signHeight}px`;
  signAreaShell.style.right = "auto";

  const toolbarTop = Math.max(signTop - SIGNATURE_BOX.toolbarOffset, 16);
  signatureToolbar.style.top = `${toolbarTop}px`;
  signatureToolbar.style.left = "auto";
  signatureToolbar.style.right = `${Math.max(frameWidth - signLeft - signWidth, 16)}px`;
}

async function renderPdfPreview() {
  if (!window.pdfjsLib || !window.SAMPLE_PDF_BASE64) {
    pdfFallback.hidden = false;
    pdfRenderCanvas.hidden = true;
    return;
  }

  if (pdfRenderTask) {
    try {
      await pdfRenderTask.cancel();
    } catch (error) {
      console.warn("Previous PDF render could not be cancelled cleanly.", error);
    }
  }

  try {
    const pdfData = base64ToUint8Array(window.SAMPLE_PDF_BASE64);

    if (!pdfDocProxy) {
      pdfDocProxy = await window.pdfjsLib.getDocument({ data: pdfData }).promise;
    }

    extraPdfPages.innerHTML = "";

    const containerWidth = Math.max(pdfPages.clientWidth, pdfPageFrame.parentElement.clientWidth);
    const firstPage = await pdfDocProxy.getPage(1);
    const baseViewport = firstPage.getViewport({ scale: 1 });
    const scale = containerWidth / baseViewport.width;
    const viewport = firstPage.getViewport({ scale });
    const dpr = window.devicePixelRatio || 1;

    pdfPageFrame.style.height = `${viewport.height}px`;
    pdfRenderCanvas.width = Math.floor(viewport.width * dpr);
    pdfRenderCanvas.height = Math.floor(viewport.height * dpr);
    pdfRenderCanvas.style.width = `${viewport.width}px`;
    pdfRenderCanvas.style.height = `${viewport.height}px`;

    const renderContext = {
      canvasContext: pdfRenderCanvas.getContext("2d"),
      viewport,
      transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null,
    };

    pdfRenderTask = firstPage.render(renderContext);
    await pdfRenderTask.promise;

    for (let pageNumber = 2; pageNumber <= pdfDocProxy.numPages; pageNumber += 1) {
      const page = await pdfDocProxy.getPage(pageNumber);
      const extraViewport = page.getViewport({ scale });
      const pageShell = document.createElement("div");
      const pageCanvas = document.createElement("canvas");
      const pageContext = pageCanvas.getContext("2d");

      pageShell.className = "extra-pdf-page";
      pageCanvas.className = "extra-pdf-canvas";
      pageCanvas.width = Math.floor(extraViewport.width * dpr);
      pageCanvas.height = Math.floor(extraViewport.height * dpr);
      pageCanvas.style.width = `${extraViewport.width}px`;
      pageCanvas.style.height = `${extraViewport.height}px`;
      pageShell.appendChild(pageCanvas);
      extraPdfPages.appendChild(pageShell);

      await page.render({
        canvasContext: pageContext,
        viewport: extraViewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null,
      }).promise;
    }

    pdfFallback.hidden = true;
    pdfRenderCanvas.hidden = false;
    positionSignatureArea();
    updateCanvasSize();
  } catch (error) {
    console.error(error);
    pdfFallback.hidden = false;
    pdfRenderCanvas.hidden = true;
  } finally {
    pdfRenderTask = null;
  }
}

async function buildSignedPdfBytes() {
  if (!window.PDFLib || !window.SAMPLE_PDF_BASE64) {
    throw new Error("PDF signing libraries are not available.");
  }

  const { PDFDocument } = window.PDFLib;
  const pdfBytes = base64ToUint8Array(window.SAMPLE_PDF_BASE64);
  const pdfDoc = await PDFDocument.load(pdfBytes);
  const firstPage = pdfDoc.getPages()[0];

  if (!firstPage) {
    throw new Error("No PDF page is available for signing.");
  }

  if (!hasSignature()) {
    return pdfDoc.save();
  }

  const signatureImageBytes = await fetch(signatureCanvas.toDataURL("image/png")).then((response) =>
    response.arrayBuffer()
  );
  const signatureImage = await pdfDoc.embedPng(signatureImageBytes);
  const { width: pageWidth, height: pageHeight } = firstPage.getSize();
  const targetWidth = pageWidth * SIGNATURE_BOX.widthRatio;
  const targetHeight = pageHeight * SIGNATURE_BOX.heightRatio;
  const targetX = pageWidth - pageWidth * SIGNATURE_BOX.rightRatio - targetWidth;
  const targetY = pageHeight * SIGNATURE_BOX.bottomRatio;

  firstPage.drawImage(signatureImage, {
    x: targetX,
    y: targetY,
    width: targetWidth,
    height: targetHeight,
  });

  return pdfDoc.save();
}

function updateCanvasSize() {
  const rect = signAreaShell.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;

  signatureCanvas.width = Math.max(1, Math.floor(rect.width * dpr));
  signatureCanvas.height = Math.max(1, Math.floor(rect.height * dpr));

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  redrawCanvas();
}

function getCanvasPoint(event) {
  const rect = signatureCanvas.getBoundingClientRect();
  const clientX = event.clientX;
  const clientY = event.clientY;

  return {
    x: Math.min(Math.max(clientX - rect.left, 0), rect.width),
    y: Math.min(Math.max(clientY - rect.top, 0), rect.height),
  };
}

function normalizePoint(point) {
  const rect = signatureCanvas.getBoundingClientRect();

  return {
    x: rect.width ? point.x / rect.width : 0,
    y: rect.height ? point.y / rect.height : 0,
  };
}

function denormalizePoint(point) {
  const rect = signatureCanvas.getBoundingClientRect();

  return {
    x: point.x * rect.width,
    y: point.y * rect.height,
  };
}

function drawStroke(stroke) {
  if (!stroke.points.length) {
    return;
  }

  const isEraser = stroke.tool === "eraser";
  ctx.save();
  ctx.globalCompositeOperation = isEraser ? "destination-out" : "source-over";
  ctx.strokeStyle = isEraser ? "rgba(0,0,0,1)" : "#102f73";
  ctx.lineWidth = isEraser ? 18 : 2.8;
  ctx.beginPath();

  const firstPoint = denormalizePoint(stroke.points[0]);
  ctx.moveTo(firstPoint.x, firstPoint.y);

  if (stroke.points.length === 1) {
    ctx.lineTo(firstPoint.x + 0.01, firstPoint.y + 0.01);
  } else {
    stroke.points.slice(1).forEach((point) => {
      const currentPoint = denormalizePoint(point);
      ctx.lineTo(currentPoint.x, currentPoint.y);
    });
  }

  ctx.stroke();
  ctx.restore();
}

function redrawCanvas() {
  const rect = signatureCanvas.getBoundingClientRect();
  ctx.clearRect(0, 0, rect.width, rect.height);
  strokes.forEach(drawStroke);

  const hasSignature = strokes.some((stroke) => stroke.tool === "pen" && stroke.points.length > 0);
  pdfPageFrame.classList.toggle("signature-visible", hasSignature);
}

function setTool(tool) {
  currentTool = tool;
  penToolBtn.classList.toggle("active", tool === "pen");
  eraserToolBtn.classList.toggle("active", tool === "eraser");
}

function setEditMode(enabled) {
  if (documentState !== "pending" && enabled) {
    return;
  }

  editMode = enabled;
  pdfPageFrame.classList.toggle("edit-active", editMode);
  editToggleBtn.classList.toggle("active", editMode);
  editToggleBtn.setAttribute("aria-pressed", String(editMode));
  editToggleBtn.textContent = editMode ? "Edit Mode: On" : "Edit Mode: Off";
  signatureToolbar.setAttribute("aria-hidden", String(!editMode));
}

function setDocumentState(nextState) {
  documentState = nextState;
  statusBadge.classList.remove("pending", "completed", "rejected");

  if (nextState === "completed") {
    statusBadge.textContent = "Completed";
    statusBadge.classList.add("completed");
    statusCaption.textContent = "Signed on this secure link";
    statusBanner.hidden = false;
    statusBanner.textContent = "The document has been signed and submitted successfully.";
    statusBanner.className = "status-banner completed";
    rejectBtn.disabled = true;
    editToggleBtn.disabled = true;
    submitBtn.disabled = true;
  } else if (nextState === "rejected") {
    statusBadge.textContent = "Rejected";
    statusBadge.classList.add("rejected");
    statusCaption.textContent = "Signing request declined";
    statusBanner.hidden = false;
    statusBanner.textContent = "This signing request has been rejected and marked for follow-up.";
    statusBanner.className = "status-banner rejected";
    rejectBtn.disabled = true;
    editToggleBtn.disabled = true;
    submitBtn.disabled = true;
  } else {
    statusBadge.textContent = "Pending Signature";
    statusBadge.classList.add("pending");
    statusCaption.textContent = "Waiting for signer action";
    statusBanner.hidden = true;
    statusBanner.textContent = "";
    statusBanner.className = "status-banner";
    rejectBtn.disabled = false;
    editToggleBtn.disabled = false;
    submitBtn.disabled = false;
  }

  if (nextState !== "pending") {
    setEditMode(false);
  }
}

function openModal(modal) {
  modal.hidden = false;
  document.body.classList.add("modal-open");
}

function closeModal(modal) {
  modal.hidden = true;
  const anyModalOpen = !rejectModal.hidden || !successModal.hidden;
  document.body.classList.toggle("modal-open", anyModalOpen);
}

function startStroke(event) {
  if (!editMode || documentState !== "pending") {
    return;
  }

  event.preventDefault();
  drawing = true;
  activeStroke = {
    tool: currentTool,
    points: [normalizePoint(getCanvasPoint(event))],
  };
  strokes.push(activeStroke);
  signatureCanvas.setPointerCapture(event.pointerId);
  redrawCanvas();
}

function moveStroke(event) {
  if (!drawing || !activeStroke) {
    return;
  }

  event.preventDefault();
  activeStroke.points.push(normalizePoint(getCanvasPoint(event)));
  redrawCanvas();
}

function endStroke(event) {
  if (!drawing) {
    return;
  }

  drawing = false;
  activeStroke = null;

  if (event.pointerId !== undefined) {
    signatureCanvas.releasePointerCapture(event.pointerId);
  }

  redrawCanvas();
}

function clearSignature() {
  strokes = [];
  redrawCanvas();
}

function hasSignature() {
  return strokes.some((stroke) => stroke.tool === "pen" && stroke.points.length > 0);
}

downloadBtn.addEventListener("click", async () => {
  downloadBtn.disabled = true;
  downloadBtn.textContent = hasSignature() ? "Preparing Signed PDF..." : "Preparing PDF...";

  try {
    const signedPdfBytes = await buildSignedPdfBytes();
    const filename = hasSignature() ? "sample-signed.pdf" : "sample.pdf";
    const blob = new Blob([signedPdfBytes], { type: "application/pdf" });
    downloadBlob(blob, filename);
  } catch (error) {
    console.error(error);
    window.alert("Unable to generate the signed PDF download in this browser.");
  } finally {
    downloadBtn.disabled = false;
    downloadBtn.textContent = originalDownloadLabel;
  }
});

rejectBtn.addEventListener("click", () => {
  if (documentState !== "pending") {
    return;
  }

  openModal(rejectModal);
});

editToggleBtn.addEventListener("click", () => {
  setEditMode(!editMode);
});

submitBtn.addEventListener("click", () => {
  if (!hasSignature()) {
    window.alert("Please sign in the highlighted area before submitting.");
    return;
  }

  // Backend integration point:
  // 1. Capture the current canvas signature data.
  // 2. Merge it onto the target PDF page server-side or via a signing service.
  // 3. Save the signed document, store audit log events, and upload the final file to cloud storage.
  openModal(successModal);
  setDocumentState("completed");
});

rejectCloseBtn.addEventListener("click", () => closeModal(rejectModal));
cancelRejectBtn.addEventListener("click", () => closeModal(rejectModal));

confirmRejectBtn.addEventListener("click", () => {
  const reason = rejectReason.value.trim();

  // Backend integration point:
  // Send the rejection decision and optional reason to an API,
  // then append an audit-log entry tied to this secure signing session.
  closeModal(rejectModal);
  setDocumentState("rejected");

  if (reason) {
    statusBanner.textContent = `This signing request has been rejected. Reason: ${reason}`;
  }

  rejectReason.value = "";
});

successCloseBtn.addEventListener("click", () => closeModal(successModal));
successOkBtn.addEventListener("click", () => closeModal(successModal));

[rejectModal, successModal].forEach((modal) => {
  modal.addEventListener("click", (event) => {
    if (event.target === modal) {
      closeModal(modal);
    }
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeModal(rejectModal);
    closeModal(successModal);
  }
});

penToolBtn.addEventListener("click", () => setTool("pen"));
eraserToolBtn.addEventListener("click", () => setTool("eraser"));

undoBtn.addEventListener("click", () => {
  strokes.pop();
  redrawCanvas();
});

clearBtn.addEventListener("click", clearSignature);
doneBtn.addEventListener("click", () => setEditMode(false));

signatureCanvas.addEventListener("pointerdown", startStroke);
signatureCanvas.addEventListener("pointermove", moveStroke);
signatureCanvas.addEventListener("pointerup", endStroke);
signatureCanvas.addEventListener("pointercancel", endStroke);
signatureCanvas.addEventListener("pointerleave", (event) => {
  if (drawing && event.buttons === 0) {
    endStroke(event);
  }
});

window.addEventListener("resize", () => {
  window.clearTimeout(resizeFrame);
  resizeFrame = window.setTimeout(() => {
    renderPdfPreview();
  }, 120);
});

window.addEventListener("pdfjsready", () => {
  renderPdfPreview();
});

setTool("pen");
setDocumentState("pending");
renderPdfPreview();
