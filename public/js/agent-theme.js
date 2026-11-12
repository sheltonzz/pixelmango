(() => {
  const key = 'pixel-mango-theme';
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  let preference = 'system';
  try { preference = localStorage.getItem(key) || 'system'; } catch {}
  if (!['light', 'dark', 'system'].includes(preference)) preference = 'system';
  function apply() {
    const theme = preference === 'system' ? (system.matches ? 'dark' : 'light') : preference;
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#101114' : '#F7F7F5');
    document.querySelectorAll('[data-theme-choice]').forEach(button => {
      const selected = button.dataset.themeChoice === preference;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-checked', String(selected));
    });
  }
  apply();
  system.addEventListener('change', apply);
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    preference = ['light', 'dark', 'system'].includes(event.newValue) ? event.newValue : 'system';
    apply();
  });
  document.addEventListener('DOMContentLoaded', () => {
    const control = document.createElement('div');
    control.className = 'theme-control';
    control.setAttribute('role','radiogroup');
    control.setAttribute('aria-label','外观主题');
    control.innerHTML = '<button type="button" role="radio" data-theme-choice="light">浅色</button><button type="button" role="radio" data-theme-choice="dark">深色</button><button type="button" role="radio" data-theme-choice="system">自动</button>';
    const narrow = window.matchMedia('(max-width:700px)');
    const settings = document.getElementById('mobile-theme-settings');
    function placeControl() {
      settings.hidden = !narrow.matches;
      if (narrow.matches) settings.append(control);
      else document.querySelector('.topbar-right').prepend(control);
    }
    placeControl();
    narrow.addEventListener('change', placeControl);
    control.addEventListener('click', event => {
      const button = event.target.closest('[data-theme-choice]');
      if (!button) return;
      preference = button.dataset.themeChoice;
      try { localStorage.setItem(key, preference); } catch {}
      apply();
    });
    const labels = {
      'knowledge-view':'团队知识库',
      'chat-view':'工作群聊',
      'toolkit-view':'专家、技能与模型',
      'memory-view':'团队记忆'
    };
    for (const [id, label] of Object.entries(labels)) {
      document.querySelector(`#${id} .eyebrow`)?.replaceChildren(label);
    }
    apply();
  });
})();
