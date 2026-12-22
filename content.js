function element(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}

function addTags(container, tags, className) {
  const list = element('div', className);
  tags.forEach((tag) => list.append(element('span', '', tag)));
  container.append(list);
}

function safeProjectUrl(value) {
  if (!value) return '';
  if (/^https:\/\//i.test(value)) return value;
  if (!value.startsWith('//') && !value.includes('..') && !value.includes(':')) return value;
  return '';
}

function safeImagePath(value) {
  if (value === 'assets/portrait.png') return value;
  return /^assets\/uploads\/[a-f0-9]{32}\.(?:jpg|png|webp)$/.test(value || '') ? value : '';
}

function renderProfile(profile) {
  const portrait = document.getElementById('profilePortrait');
  const imagePath = safeImagePath(profile.portrait);
  if (imagePath) portrait.src = imagePath;
}

function renderUpdates(updates) {
  const container = document.getElementById('updatesContent');
  container.replaceChildren();
  if (!updates.length) {
    container.append(element('p', 'updates-empty', 'New updates will appear here.'));
    return;
  }
  updates.forEach((update) => {
    const card = element('article', 'update-card reveal visible');
    const imagePath = safeImagePath(update.image);
    if (imagePath) {
      const image = element('img', 'update-image');
      image.src = imagePath;
      image.alt = update.title ? `Photo for ${update.title}` : 'Update photo';
      image.loading = 'lazy';
      card.append(image);
    } else {
      card.append(element('div', 'update-image-placeholder', 'DM'));
    }
    const copy = element('div', 'update-copy');
    const meta = element('div', 'update-meta');
    if (update.category) meta.append(element('span', '', update.category));
    if (update.date) meta.append(element('time', '', update.date));
    copy.append(meta, element('h3', '', update.title), element('p', '', update.summary));
    card.append(copy);
    container.append(card);
  });
}

function projectArtwork(project) {
  const art = element('div', `project-art ${project.visual}-art`);
  if (project.visual === 'budget') {
    art.classList.add('budget-art');
    art.append(element('div', 'chart-label', 'INVENTORY COST'));
    const bars = element('div', 'chart-bars');
    [88, 70, 52, 38, 27].forEach((height) => {
      const bar = element('i');
      bar.style.height = `${height}%`;
      bars.append(bar);
    });
    const result = element('div', 'chart-result');
    result.append(element('b', '', '−15%'), element('small', '', 'Surplus inventory cost'));
    art.append(bars, result);
  } else if (project.visual === 'billing') {
    art.classList.add('mobile-art');
    const phone = element('div', 'phone');
    phone.append(element('div', 'phone-notch'));
    const heading = element('div', 'phone-head', 'Hospital Billing');
    heading.append(element('small', '', 'Revenue dashboard'));
    phone.append(heading);
    const stat = element('div', 'phone-stat', 'ETB');
    stat.append(element('b', '', '24,850'), element('small', '', "Today's collection"));
    phone.append(stat);
    for (let index = 0; index < 2; index += 1) {
      const row = element('div', 'phone-row');
      row.append(element('i'), element('span'));
      phone.append(row);
    }
    phone.append(element('div', 'phone-button'));
    art.append(phone, element('div', 'mobile-bubble', '40% fewer\nbilling errors'));
  } else if (project.visual === 'training') {
    art.classList.add('training-art');
    const people = element('div', 'people');
    for (let index = 0; index < 5; index += 1) people.append(element('i', '', '●'));
    art.append(people, element('strong', '', '50+'), element('small', '', 'Healthcare workers trained'));
    const lines = element('div', 'training-lines');
    for (let index = 0; index < 3; index += 1) lines.append(element('i'));
    art.append(lines);
  } else if (project.visual === 'hospital') {
    const image = element('img');
    image.src = 'https://images.unsplash.com/photo-1519494026892-80bbd2d6fd0d?auto=format&fit=crop&w=900&q=85';
    image.alt = 'Bright, modern hospital corridor';
    image.loading = 'lazy';
    image.style.cssText = 'width:100%;height:100%;object-fit:cover';
    art.append(image);
  } else {
    art.append(element('span', 'skill-icon', '✳'));
  }
  return art;
}

function renderProjects(projects) {
  const container = document.getElementById('projectsContent');
  container.replaceChildren();
  projects.forEach((project, index) => {
    const card = element('article', `project-card reveal visible${index === 0 ? ' project-feature' : ''}`);
    const header = element('div', 'project-top');
    header.append(element('span', '', project.category), element('span', 'project-arrow', '↗'));
    card.append(header, projectArtwork(project), element('h3', '', project.title), element('p', '', project.description));
    addTags(card, project.tags, 'project-tags');
    const tagContainer = card.querySelector('.project-tags');
    const liveUrl = safeProjectUrl(project.url);
    const previewUrl = safeProjectUrl(project.conceptUrl);
    if (liveUrl || previewUrl) {
      tagContainer.replaceChildren();
      if (liveUrl) {
        const link = element('a');
        link.href = liveUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.append(element('span', '', 'Visit live website ↗'));
        tagContainer.append(link);
      }
      if (previewUrl) {
        const link = element('a');
        link.href = previewUrl;
        link.append(element('span', '', 'View concept preview ↗'));
        tagContainer.append(link);
      }
    }
    container.append(card);
  });
}

function renderExperience(experience) {
  const container = document.getElementById('experienceContent');
  container.replaceChildren();
  experience.forEach((item) => {
    const article = element('article', 'impact-card reveal visible');
    article.append(element('div', 'impact-date', item.date));
    const body = element('div', 'impact-body');
    const roleLine = element('div', 'role-line');
    roleLine.append(element('h3', '', item.role), element('span', 'tag', item.tag));
    body.append(roleLine, element('h4', '', item.organization), element('p', '', item.description));
    const list = element('ul');
    item.highlights.slice(0, 2).forEach((highlight) => list.append(element('li', '', highlight)));
    body.append(list);
    article.append(body);
    container.append(article);
  });
}

function renderSkills(skills) {
  const container = document.getElementById('skillsContent');
  container.replaceChildren();
  skills.forEach((skill, index) => {
    const card = element('article', 'skill-card reveal visible');
    card.append(
      element('span', 'skill-number', String(index + 1).padStart(2, '0')),
      element('div', 'skill-icon', skill.icon),
      element('h3', '', skill.title),
      element('p', '', skill.description),
    );
    addTags(card, skill.tags, 'chips');
    container.append(card);
  });
}

function renderEducation(education) {
  const container = document.getElementById('educationContent');
  container.replaceChildren();
  education.forEach((item) => {
    const article = element('article', 'edu-item reveal visible');
    const detail = element('div');
    detail.append(element('h3', '', item.title), element('p', '', item.institution));
    if (item.details) detail.append(element('small', '', item.details));
    article.append(element('span', 'edu-year', item.year), detail);
    container.append(article);
  });
}

function renderContact(contact) {
  const emailLink = document.getElementById('contactEmailLink');
  const phoneLink = document.getElementById('contactPhoneLink');
  const emailButton = document.getElementById('emailButton');
  emailLink.href = `mailto:${contact.email}`;
  emailLink.textContent = contact.email;
  phoneLink.href = `tel:${contact.phone.replace(/[^\d+]/g, '')}`;
  phoneLink.textContent = contact.phone;
  emailButton.href = `mailto:${contact.email}`;
  document.getElementById('contactLocation').textContent = contact.location;
}

fetch('/api/public/content', { headers: { Accept: 'application/json' } })
  .then((response) => {
    if (!response.ok) throw new Error(`Content request failed (${response.status}).`);
    return response.json();
  })
  .then((content) => {
    renderProfile(content.profile);
    renderProjects(content.projects);
    renderUpdates(content.updates);
    renderExperience(content.experience);
    renderSkills(content.skills);
    renderEducation(content.education);
    renderContact(content.contact);
  })
  .catch((error) => {
    if (['localhost', '127.0.0.1'].includes(location.hostname)) {
      console.error('Could not load editable portfolio content:', error);
      const status = document.getElementById('contentStatus');
      status.textContent = 'Admin-managed content is unavailable. Start the local portfolio server to load saved updates.';
      status.hidden = false;
    } else {
      console.info('Static hosting detected; displaying bundled portfolio content.');
      const adminLink = document.querySelector('.admin-link');
      if (adminLink) adminLink.hidden = true;
    }
  });
