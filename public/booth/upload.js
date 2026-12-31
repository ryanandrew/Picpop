import { openSession } from "./access.js";

const $ = (selector) => document.querySelector(selector);
const form = $("#upload");
const input = $("#file");
const drop = $("#drop");
const preview = $("#preview");
const success = $("#success");
const error = $("#error");
const choose = $("#choose");
const remove = $("#remove");
let selected;
let busy = false;

function showError(message = "") {
  error.hidden = !message;
  error.textContent = message;
}

function setBusy(value) {
  busy = value;
  for (const control of form.elements) control.disabled = busy;
  form.setAttribute("aria-busy", String(busy));
}

function setPhoto(blob) {
  if (selected) URL.revokeObjectURL(preview.src);
  selected = blob;
  input.value = "";
  drop.classList.toggle("selected", !!blob);
  choose.hidden = !!blob;
  remove.hidden = preview.hidden = !blob;
  if (blob) preview.src = URL.createObjectURL(blob);
  else preview.removeAttribute("src");
}

// Redraw the decoded photo to respect its orientation and leave EXIF data on the device.
async function prepare(file) {
  if (file.size > 20 * 1024 * 1024) throw new Error("Choose a photo smaller than 20 MB.");
  if (!/^image\/(jpe?g|png|webp|heic|heif)$/i.test(file.type)) {
    throw new Error("Please choose a JPEG, PNG or WebP photo.");
  }
  const img = new Image();
  img.src = URL.createObjectURL(file);
  try {
    await img.decode();
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1920 / Math.max(img.naturalWidth, img.naturalHeight));
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.87));
    if (!jpeg) throw new Error();
    return jpeg;
  } catch {
    throw new Error("This browser can’t read that photo. Try a JPEG, PNG or WebP.");
  } finally {
    URL.revokeObjectURL(img.src);
  }
}

async function select(file) {
  if (!file || busy) return;
  showError();
  setBusy(true);
  $("#choose-title").textContent = "Preparing photo…";
  try {
    setPhoto(await prepare(file));
  } catch (err) {
    setPhoto(null);
    showError(err.message);
  } finally {
    setBusy(false);
    $("#choose-title").textContent = "Choose a photo";
  }
}

choose.onclick = () => input.click();
input.onchange = () => select(input.files[0]);
remove.onclick = () => {
  setPhoto(null);
  showError();
  choose.focus();
};
drop.ondragover = event => {
  event.preventDefault();
  if (!busy) drop.classList.add("over");
};
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = event => {
  event.preventDefault();
  drop.classList.remove("over");
  select(event.dataTransfer.files[0]);
};
function count() {
  $("#count").textContent = $("#caption").value.length + "/120";
}
$("#caption").oninput = count;
count();

form.onsubmit = async event => {
  event.preventDefault();
  if (busy) return;
  if (!selected) {
    showError("Choose a photo to add to the slideshow.");
    choose.focus();
    return;
  }
  showError();
  const body = new FormData(form);
  body.set("photo", selected, "photo.jpg");
  setBusy(true);
  $("#submit span").textContent = "Uploading…";
  try {
    const response = await fetch("api/photos", { method: "POST", body });
    const details = await response.json().catch(() => ({}));
    if (!response.ok || !details.id) {
      showError(details.error || "Upload failed. Please try again.");
      return;
    }
    $("#success img").src = preview.src;
    form.hidden = true;
    success.hidden = false;
    $("#success h2").focus({ preventScroll: true });
  } catch {
    showError("Couldn’t reach the booth. Check your connection and try again.");
  } finally {
    setBusy(false);
    $("#submit span").textContent = "Add to slideshow";
  }
};

$("#again").onclick = () => {
  success.hidden = true;
  $("#success img").removeAttribute("src");
  form.hidden = false;
  setPhoto(null);
  $("#caption").value = "";
  count();
  choose.focus({ preventScroll: true });
};

const gate = $("#gate");
openSession("guest").then(session => {
  if (!session) {
    $("#gate h2").textContent = "Scan to join";
    $("#gate p").textContent = "Scan the current QR code on the slideshow to share a photo. No account needed.";
    return;
  }
  gate.hidden = true;
  form.hidden = false;
  if (session.demo) {
    for (const link of document.querySelectorAll('a[href="display"]')) link.hidden = false;
  }
}).catch(() => {
  $("#gate h2").textContent = "Can’t reach the booth";
  $("#gate p").textContent = "Check your connection and scan the QR code again.";
});
