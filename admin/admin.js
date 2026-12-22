const sections = {
  profile: {
    title: 'Profile & photo',
    fields: [
      ['portrait', 'Profile photo', 'upload', 'PNG, JPEG, or WebP · maximum 5 MB'],
    ],
    blank: { portrait: 'assets/portrait.png' },
    primary: 'portrait',
    secondary: '',
  },
  projects: {
    title: 'Projects',
    fields: [
      ['category', 'Category / label'],
      ['title', 'Project title'],
      ['description', 'Description', 'textarea'],
      ['tags', 'Tags', 'list', 'Comma-separated values'],
      ['visual', 'Preview style', 'select', ['budget', 'billing', 'training', 'hospital', 'generic']],
      ['url', 'Live website URL', 'url', 'Use HTTPS for external links; leave blank if none.'],
      ['conceptUrl', 'Concept preview path', 'text', 'Optional relative path, e.g. adare-hospital/index.html'],
    ],
    blank: { category: '', title: '', description: '', tags: [], visual: 'generic', url: '', conceptUrl: '' },
    primary: 'title',
    secondary: 'category',
  },
  updates: {
    title: 'Latest updates',
    fields: [
      ['title', 'Update title'],
      ['date', 'Date'],
      ['category', 'Category'],
      ['summary', 'Update text', 'textarea'],
      ['image', 'Update photo', 'upload', 'Optional · PNG, JPEG, or WebP · maximum 5 MB'],
    ],
    blank: { title: '', date: '', category: '', summary: '', image: '' },
    primary: 'title',
    secondary: 'date',
  },
  experience: {
    title: 'Experience',
    fields: [
      ['date', 'Date range'],
      ['role', 'Role'],
      ['tag', 'Category tag'],
      ['organization', 'Organization'],
      ['description', 'Summary', 'textarea'],
      ['highlights', 'Highlights', 'list', 'One item per line'],
    ],
    blank: { date: '', role: '', tag: '', organization: '', description: '', highlights: [] },
    primary: 'role',
    secondary: 'organization',
  },
  skills: {
    title: 'Skills',
    fields: [
      ['icon', 'Icon'],
      ['title', 'Skill group title'],
      ['description', 'Description', 'textarea'],
      ['tags', 'Skills / tags', 'list', 'Comma-separated values'],
    ],
    blank: { icon: '', title: '', description: '', tags: [] },
    primary: 'title',
    secondary: 'description',
  },
  education: {
    title: 'Education',
    fields: [
      ['year', 'Year / status'],
      ['title', 'Qualification'],
      ['institution', 'Institution'],
      ['details', 'Additional details', 'textarea'],
    ],
    blank: { year: '', title: '', institution: '', details: '' },
    primary: 'title',
    secondary: 'institution',
  },
  contact: {
    title: 'Contact details',
    fields: [
      ['email', 'Email address', 'email'],
      ['phone', 'Phone number'],
      ['location', 'Location'],
    ],
    blank: { email: '', phone: '', location: '' },
    primary: 'location',
    secondary: 'email',
  },
};

const loginView = document.getElementById('loginView');
const dashboardView = document.getElementById('dashboardView');
const loginForm = document.getElementById('loginForm');
const loginMessage = document.getElementById('loginMessage');
const setupForm = document.getElementById('setupForm');
const setupMessage = document.getElementById('setupMessage');
const setupUnavailable = document.getElementById('setupUnavailable');
const dashboardMessage = document.getElementById('dashboardMessage');
const sectionTitle = document.getElementById('sectionTitle');
const editorLayout = document.getElementById('editorLayout');
const passwordPanel = document.getElementById('passwordPanel');
const passwordForm = document.getElementById('passwordForm');
const passwordGuidance = document.getElementById('passwordGuidance');
const recordListWrap = document.getElementById('recordListWrap');
const recordList = document.getElementById('recordList');
const recordForm = document.getElementById('recordForm');
const fieldContainer = document.getElementById('fieldContainer');
const editorActions = document.getElementById('editorActions');
const emptyState = document.getElementById('emptyState');
const newRecordButton = document.getElementById('newRecordButton');
const deleteButton = document.getElementById('deleteButton');
const sectionNav = document.getElementById('sectionNav');

let csrfToken = '';
let currentSection = 'projects';
let records = [];
let selectedId = null;
let isNewRecord = false;
let cloudKeyAuthentication = false;

async function request(path, options = {}) {
  const isBinaryBody = typeof Blob !== 'undefined' && options.body instanceof Blob;
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body && !isBinaryBody ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  let payload = {};
  try {
    payload = await response.json();
  } catch {
    payload = {};
  }
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
  return payload;
}

function showLogin() {
  loginView.hidden = false;
  dashboardView.hidden = true;
  loginForm.elements.password.value = '';
  loginForm.elements.password.type = 'password';
}

function configurePasswordForm(keyAuthentication) {
  cloudKeyAuthentication = keyAuthentication;
  const minimumLength = keyAuthentication ? 43 : 14;
  for (const name of ['currentPassword', 'newPassword', 'confirmPassword']) {
    passwordForm.elements[name].minLength = minimumLength;
  }
  passwordGuidance.textContent = keyAuthentication
    ? 'Cloudflare Free uses a generated 43-character access key. Generate a new one and store it in your password manager.'
    : 'Enter your current password, then choose a new one of at least 14 characters.';
  document.getElementById('generatePasswordKeyButton').hidden = !keyAuthentication;
}

async function showDashboard(token, keyAuthentication = false) {
  configurePasswordForm(keyAuthentication);
  csrfToken = token;
  loginView.hidden = true;
  dashboardView.hidden = false;
  await loadSection(currentSection);
}

function showSetup(enabled) {
  loginView.hidden = false;
  dashboardView.hidden = true;
  loginForm.hidden = true;
  setupForm.hidden = !enabled;
  setupUnavailable.hidden = enabled;
}

function generateAccessKey(input, confirmation, message) {
  if (!globalThis.crypto?.getRandomValues) {
    message.textContent = 'Secure key generation is unavailable in this browser.';
    return;
  }
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const key = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  input.value = key;
  confirmation.value = key;
  input.type = 'text';
  confirmation.type = 'text';
  message.textContent = 'Secure key generated. Copy it to your password manager before continuing.';
}

function setMessage(message, isError = false) {
  dashboardMessage.textContent = message;
  dashboardMessage.classList.toggle('error', isError);
}

async function uploadImage(fileInput, pathInput, preview) {
  const file = fileInput.files[0];
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    setMessage('Images must be 5 MB or smaller.', true);
    fileInput.value = '';
    return;
  }
  setMessage('Uploading image…');
  try {
    const result = await request('/api/admin/upload', {
      method: 'POST',
      headers: { 'Content-Type': file.type, 'X-CSRF-Token': csrfToken },
      body: file,
    });
    pathInput.value = result.path;
    preview.src = `/${result.path}`;
    preview.hidden = false;
    setMessage('Photo uploaded. Save changes to publish it.');
  } catch (error) {
    setMessage(error.message, true);
  } finally {
    fileInput.value = '';
  }
}

function makeField(name, labelText, type, value, hint) {
  const label = document.createElement('label');
  label.className = 'field';
  label.append(document.createTextNode(labelText));
  if (typeof hint === 'string') {
    const help = document.createElement('small');
    help.className = 'field-hint';
    help.textContent = hint;
    label.append(help);
  }
  let input;
  const extraControls = [];
  if (type === 'upload') {
    input = document.createElement('input');
    input.type = 'text';
    input.readOnly = true;
    input.placeholder = 'No photo uploaded';
    input.value = value || '';
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/png,image/jpeg,image/webp';
    fileInput.setAttribute('aria-label', `Upload ${labelText.toLowerCase()}`);
    const preview = document.createElement('img');
    preview.className = 'image-preview';
    preview.alt = `Preview of ${labelText.toLowerCase()}`;
    preview.hidden = !value;
    if (value) preview.src = `/${value}`;
    fileInput.addEventListener('change', () => uploadImage(fileInput, input, preview));
    extraControls.push(fileInput, preview);
  } else if (type === 'select') {
    input = document.createElement('select');
    for (const optionValue of hint) {
      const option = document.createElement('option');
      option.value = optionValue;
      option.textContent = optionValue;
      input.append(option);
    }
    input.value = value || hint[0];
  } else if (type === 'textarea' || type === 'list') {
    input = document.createElement('textarea');
    if (type === 'list') {
      input.dataset.list = name;
      input.placeholder = hint === 'One item per line' ? 'One item per line' : 'Comma-separated values';
      input.value = Array.isArray(value) ? value.join(type === 'list' && hint === 'One item per line' ? '\n' : ', ') : '';
    } else {
      input.value = value || '';
    }
  } else {
    input = document.createElement('input');
    input.type = type === 'email' || type === 'url' ? type : 'text';
    input.value = value || '';
    input.maxLength = name === 'description' || name === 'details' ? 5000 : 500;
    if (type === 'url') input.placeholder = 'https://example.com';
  }
  input.name = name;
  if (name !== 'tags' && name !== 'highlights') input.required = !['details', 'url', 'conceptUrl', 'image'].includes(name);
  label.append(input, ...extraControls);
  return label;
}

function renderEditor(record) {
  fieldContainer.replaceChildren();
  const config = sections[currentSection];
  for (const [name, label, type, hint] of config.fields) {
    const field = makeField(name, label, type || 'text', record[name], hint);
    fieldContainer.append(field);
  }
  fieldContainer.hidden = false;
  editorActions.hidden = false;
  emptyState.hidden = true;
  deleteButton.hidden = ['contact', 'profile'].includes(currentSection) || isNewRecord;
}

function renderList() {
  recordList.replaceChildren();
  if (['contact', 'profile'].includes(currentSection)) {
    recordListWrap.hidden = true;
    newRecordButton.hidden = true;
    return;
  }
  recordListWrap.hidden = false;
  newRecordButton.hidden = false;
  const config = sections[currentSection];
  records.forEach((record) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'record-item';
    button.classList.toggle('active', record.id === selectedId);
    button.addEventListener('click', () => {
      selectedId = record.id;
      isNewRecord = false;
      renderList();
      renderEditor(record);
      setMessage('');
    });
    const primary = document.createElement('strong');
    primary.textContent = record[config.primary] || 'Untitled item';
    const secondary = document.createElement('small');
    secondary.textContent = record[config.secondary] || '';
    button.append(primary, secondary);
    recordList.append(button);
  });
}

async function loadSection(section) {
  currentSection = section;
  selectedId = null;
  isNewRecord = false;
  if (section === 'password') {
    sectionTitle.textContent = 'Change password';
    newRecordButton.hidden = true;
    editorLayout.hidden = true;
    passwordPanel.hidden = false;
    passwordForm.reset();
    setMessage('');
    sectionNav.querySelectorAll('button').forEach((button) => {
      button.classList.toggle('active', button.dataset.section === section);
    });
    return;
  }
  editorLayout.hidden = false;
  passwordPanel.hidden = true;
  const config = sections[section];
  sectionTitle.textContent = config.title;
  sectionNav.querySelectorAll('button').forEach((button) => {
    button.classList.toggle('active', button.dataset.section === section);
  });
  setMessage('Loading…');
  try {
    const result = await request(`/api/admin/content/${section}`);
    if (currentSection !== section) return;
    records = result;
    if (['contact', 'profile'].includes(section)) {
      renderList();
      renderEditor(result);
    } else {
      renderList();
      const first = records[0];
      if (first) {
        selectedId = first.id;
        renderList();
        renderEditor(first);
      } else {
        fieldContainer.hidden = true;
        editorActions.hidden = true;
        emptyState.hidden = false;
      }
    }
    setMessage('');
  } catch (error) {
    if (currentSection !== section) return;
    fieldContainer.hidden = true;
    editorActions.hidden = true;
    emptyState.hidden = false;
    recordList.replaceChildren();
    setMessage(error.message, true);
  }
}

function editorValue() {
  const currentRecord = ['contact', 'profile'].includes(currentSection)
    ? records
    : isNewRecord
      ? sections[currentSection].blank
      : records.find((item) => item.id === selectedId);
  const value = { ...currentRecord };
  for (const field of sections[currentSection].fields) {
    const [name, , type, hint] = field;
    const input = fieldContainer.querySelector(`[name="${name}"]`);
    if (!input) continue;
    if (type === 'list') {
      const separator = hint === 'One item per line' ? /\r?\n/ : ',';
      value[name] = input.value.split(separator).map((item) => item.trim()).filter(Boolean);
    } else {
      value[name] = input.value.trim();
    }
  }
  if (isNewRecord) value.id = crypto.randomUUID();
  return value;
}

async function saveRecord(event) {
  event.preventDefault();
  const value = editorValue();
  let payload;
  if (['contact', 'profile'].includes(currentSection)) {
    payload = value;
  } else if (isNewRecord) {
    payload = currentSection === 'updates' ? [value, ...records] : [...records, value];
  } else {
    payload = records.map((record) => record.id === selectedId ? value : record);
  }
  try {
    const result = await request(`/api/admin/content/${currentSection}`, {
      method: 'PUT',
      headers: { 'X-CSRF-Token': csrfToken },
      body: JSON.stringify(payload),
    });
    records = result.content;
    selectedId = ['contact', 'profile'].includes(currentSection) ? null : value.id;
    isNewRecord = false;
    renderList();
    renderEditor(['contact', 'profile'].includes(currentSection) ? records : records.find((item) => item.id === selectedId));
    setMessage('Saved. The public portfolio now shows this update.');
  } catch (error) {
    setMessage(error.message, true);
  }
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  loginMessage.textContent = '';
  const form = new FormData(loginForm);
  try {
    const result = await request('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({
        username: form.get('username'),
        password: form.get('password'),
      }),
    });
    loginForm.reset();
    loginForm.elements.password.type = 'password';
    await showDashboard(result.csrf, result.keyAuthentication === true);
  } catch (error) {
    loginMessage.textContent = error.message;
  }
});

setupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  setupMessage.textContent = '';
  const form = new FormData(setupForm);
  const username = form.get('username');
  const bootstrapKey = form.get('bootstrapKey');
  const password = form.get('password');
  if (password !== form.get('confirmPassword')) {
    setupMessage.textContent = 'The access keys do not match.';
    return;
  }
  try {
    await request('/api/admin/setup', {
      method: 'POST',
      body: JSON.stringify({ username, bootstrapKey, password }),
    });
    loginForm.hidden = false;
    setupForm.hidden = true;
    setupUnavailable.hidden = true;
    loginForm.elements.username.value = username;
    loginForm.elements.password.value = password;
    loginForm.elements.password.type = 'text';
    loginMessage.textContent = 'Admin created. Store the generated access key in your password manager, then sign in.';
  } catch (error) {
    setupMessage.textContent = error.message;
  }
});

document.getElementById('generateSetupKeyButton').addEventListener('click', () => {
  generateAccessKey(
    setupForm.elements.password,
    setupForm.elements.confirmPassword,
    setupMessage,
  );
});

document.getElementById('generatePasswordKeyButton').addEventListener('click', () => {
  generateAccessKey(
    passwordForm.elements.newPassword,
    passwordForm.elements.confirmPassword,
    dashboardMessage,
  );
});

sectionNav.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-section]');
  if (button) loadSection(button.dataset.section);
});

newRecordButton.addEventListener('click', () => {
  const config = sections[currentSection];
  const blank = { ...config.blank };
  selectedId = null;
  isNewRecord = true;
  renderList();
  renderEditor(blank);
  setMessage('New item. Save it when you are ready.');
});

recordForm.addEventListener('submit', saveRecord);

passwordForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(passwordForm);
  const currentPassword = form.get('currentPassword');
  const newPassword = form.get('newPassword');
  if (cloudKeyAuthentication && (currentPassword.length !== 43 || newPassword.length !== 43)) {
    setMessage('Cloudflare access keys must be generated 43-character keys.', true);
    return;
  }
  if (newPassword !== form.get('confirmPassword')) {
    setMessage('The new passwords do not match.', true);
    return;
  }
  try {
    await request('/api/admin/password', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    passwordForm.reset();
    csrfToken = '';
    currentSection = 'projects';
    loginMessage.textContent = 'Password changed. Sign in again with your new password.';
    showLogin();
  } catch (error) {
    setMessage(error.message, true);
  }
});

deleteButton.addEventListener('click', async () => {
  if (!selectedId || !window.confirm('Delete this item from the portfolio?')) return;
  try {
    const nextRecords = records.filter((record) => record.id !== selectedId);
    const result = await request(`/api/admin/content/${currentSection}`, {
      method: 'PUT',
      headers: { 'X-CSRF-Token': csrfToken },
      body: JSON.stringify(nextRecords),
    });
    records = result.content;
    selectedId = records[0]?.id || null;
    renderList();
    if (selectedId) renderEditor(records[0]);
    else {
      fieldContainer.hidden = true;
      editorActions.hidden = true;
      emptyState.hidden = false;
    }
    setMessage('Item deleted.');
  } catch (error) {
    setMessage(error.message, true);
  }
});

document.getElementById('logoutButton').addEventListener('click', async () => {
  try {
    await request('/api/admin/logout', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken },
      body: JSON.stringify({}),
    });
    csrfToken = '';
    loginMessage.textContent = 'Signed out.';
    showLogin();
  } catch (error) {
    setMessage(`Could not sign out: ${error.message}`, true);
  }
});

request('/api/admin/session')
  .then((result) => {
    if (result.authenticated) return showDashboard(result.csrf, result.keyAuthentication === true);
    if (result.setupRequired) return showSetup(result.setupEnabled === true);
    showLogin();
    loginForm.hidden = false;
    setupForm.hidden = true;
    setupUnavailable.hidden = true;
  })
  .catch((error) => {
    showLogin();
    loginMessage.textContent = `Admin service unavailable: ${error.message}`;
  });
