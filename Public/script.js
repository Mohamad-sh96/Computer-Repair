const byId = (id) => document.getElementById(id);

document.addEventListener('DOMContentLoaded', () => {
  // Footer year
  byId('year').textContent = new Date().getFullYear();

  // Service request form
  const serviceForm = byId('serviceForm');
  const requestResult = byId('requestResult');

  serviceForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    requestResult.className = 'result';
    requestResult.textContent = 'Submitting your request...';

    try {
      const formData = new FormData(serviceForm);
      const res = await fetch('/api/tickets', {
        method: 'POST',
        body: formData
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Submission failed');

      requestResult.className = 'result success';
      requestResult.innerHTML = `
        Thank you! Your ticket number is <strong>${data.ticketId}</strong>.<br/>
        Check status anytime on the "Track ticket" section.
      `;
      // Save a shortcut in localStorage
      const stored = JSON.parse(localStorage.getItem('tickets') || '[]');
      stored.push({ ticketId: data.ticketId, email: formData.get('email'), createdAt: new Date().toISOString() });
      localStorage.setItem('tickets', JSON.stringify(stored));
      serviceForm.reset();
      window.location.hash = '#track';
      byId('ticketId').value = data.ticketId;
      byId('lookupEmail').value = stored.at(-1).email;
    } catch (err) {
      requestResult.className = 'result error';
      requestResult.textContent = err.message;
    }
  });

  // Tracking form
  const trackForm = byId('trackForm');
  const trackResult = byId('trackResult');
  const timeline = byId('statusTimeline');

  trackForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    trackResult.className = 'result';
    trackResult.textContent = 'Looking up your ticket...';
    timeline.innerHTML = '';

    const ticketId = byId('ticketId').value.trim();
    const email = byId('lookupEmail').value.trim();

    try {
      const res = await fetch(`/api/tickets/${encodeURIComponent(ticketId)}?email=${encodeURIComponent(email)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ticket not found');

      trackResult.className = 'result success';
      trackResult.innerHTML = `
        Ticket <strong>${data.ticketId}</strong> — Status: <strong>${prettyStatus(data.status)}</strong><br/>
        Last updated: ${new Date(data.updatedAt).toLocaleString()}
      `;

      renderTimeline(data.statusHistory || []);
    } catch (err) {
      trackResult.className = 'result error';
      trackResult.textContent = err.message;
    }
  });

  function renderTimeline(history) {
    // Ensure ordered by time
    history.sort((a, b) => new Date(a.at) - new Date(b.at));
    const steps = [
      'received',
      'in_queue',
      'diagnosing',
      'in_progress',
      'waiting_for_parts',
      'ready',
      'completed'
    ];

    const latest = history.at(-1)?.status || 'received';
    timeline.innerHTML = steps.map((s, i) => {
      const reached = history.find(h => h.status === s);
      const isDone = steps.indexOf(latest) > steps.indexOf(s);
      const isActive = latest === s;
      const klass = isActive ? 'step active' : (isDone ? 'step done' : 'step');
      const time = reached ? new Date(reached.at).toLocaleString() : '';
      return `
        <div class="${klass}">
          <div class="badge">${i + 1}</div>
          <div>
            <div class="label">${prettyStatus(s)}</div>
            <div class="muted small">${time}</div>
          </div>
        </div>
      `;
    }).join('');
  }

  function prettyStatus(s) {
    const map = {
      received: 'Received',
      in_queue: 'In queue',
      diagnosing: 'Diagnosing',
      in_progress: 'In progress',
      waiting_for_parts: 'Waiting for parts',
      ready: 'Ready for pickup',
      completed: 'Completed',
      cancelled: 'Cancelled'
    };
    return map[s] || s;
  }
});
