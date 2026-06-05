/* ═══════════════════════════════════════════════════════
   app.js — Recap Landing Page Simulator Interactivity
   ═══════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
  // Elements
  const btnScrollDemo = document.getElementById('btn-scroll-demo');
  const btnLeaveCall = document.getElementById('btn-leave-call');
  const btnRestartSim = document.getElementById('btn-restart-sim');
  const desktopNotification = document.getElementById('desktop-notification');
  const mockUrl = document.getElementById('mock-url');

  const stateCall = document.getElementById('state-call');
  const stateNotification = document.getElementById('state-notification');
  const stateExtension = document.getElementById('state-extension');

  const simTabBtns = document.querySelectorAll('.sim-tab-btn');
  const simPanels = document.querySelectorAll('.sim-panel');

  // Scroll to demo
  if (btnScrollDemo) {
    btnScrollDemo.addEventListener('click', (e) => {
      e.preventDefault();
      document.getElementById('demo').scrollIntoView({ behavior: 'smooth' });
    });
  }

  // Phase 1 -> Phase 2
  if (btnLeaveCall) {
    btnLeaveCall.addEventListener('click', () => {
      // Transition out call state
      stateCall.classList.remove('active');
      stateNotification.classList.add('active');
      mockUrl.textContent = 'chrome://newtab';

      // Animate notification sliding in
      setTimeout(() => {
        desktopNotification.style.opacity = '1';
        desktopNotification.style.transform = 'translateY(0)';
      }, 1000);
    });
  }

  // Phase 2 -> Phase 3
  if (desktopNotification) {
    desktopNotification.addEventListener('click', () => {
      stateNotification.classList.remove('active');
      stateExtension.classList.add('active');
      mockUrl.textContent = 'chrome-extension://recap/popup.html';
    });
  }

  // Phase 3 Tab navigation
  simTabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-target');
      
      // Update buttons
      simTabBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');

      // Update panels
      simPanels.forEach(panel => {
        if (panel.id === targetId) {
          panel.classList.add('active');
        } else {
          panel.classList.remove('active');
        }
      });
    });
  });

  // Restart Simulation
  if (btnRestartSim) {
    btnRestartSim.addEventListener('click', () => {
      // Reset simulator states
      stateExtension.classList.remove('active');
      stateNotification.classList.remove('active');
      stateCall.classList.add('active');

      // Reset URL
      mockUrl.textContent = 'meet.google.com/q3-planning-sync';

      // Reset notification style for next trigger
      desktopNotification.style.opacity = '0';
      desktopNotification.style.transform = 'translateY(-20px)';

      // Reset active tabs
      simTabBtns.forEach(btn => btn.classList.remove('active'));
      simTabBtns[0].classList.add('active');
      simPanels.forEach(panel => panel.classList.remove('active'));
      document.getElementById('panel-summary').classList.add('active');
    });
  }
});
