(function() {
    'use strict';

    let cachedAudioEnabled = true;
    let cachedConfettiEnabled = true;
    let cachedPersistenceEnabled = true;
    let cachedSoundThresholds = [];
    let cachedConfettiThresholds = [];
    let cachedSectionSoundThresholds = [];
    let cachedSectionConfettiThresholds = [];
    const audioPlayer = new Audio();

    function loadAndCacheSettings() {
        const defaultSoundThresholds = [{
                min: 1500,
                max: 1600,
                sound: 'audio/Victory.mp3'
            },
            {
                min: 1350,
                max: 1499,
                sound: 'audio/Success_Trumpet.mp3'
            },
            {
                min: 1100,
                max: 1349,
                sound: 'audio/Disappointed_Spongebob.mp3'
            },
            {
                min: 240,
                max: 1099,
                sound: 'audio/Boom.mp3'
            }
        ];
        const defaultConfettiThresholds = [{
                min: 1500,
                max: 1600,
                amount: 'high'
            },
            {
                min: 1350,
                max: 1499,
                amount: 'medium'
            },
            {
                min: 1100,
                max: 1349,
                amount: 'low'
            }
        ];
        const defaultSectionSoundThresholds = [{
                min: 700,
                max: 800,
                sound: 'audio/Victory.mp3'
            },
            {
                min: 600,
                max: 699,
                sound: 'audio/Success_Trumpet.mp3'
            },
            {
                min: 500,
                max: 599,
                sound: 'audio/Disappointed_Spongebob.mp3'
            },
            {
                min: 120,
                max: 499,
                sound: 'audio/Boom.mp3'
            }
        ];
        const defaultSectionConfettiThresholds = [{
                min: 700,
                max: 800,
                amount: 'high'
            },
            {
                min: 600,
                max: 699,
                amount: 'medium'
            },
            {
                min: 500,
                max: 599,
                amount: 'low'
            }
        ];
        chrome.storage.local.get(['audioEnabled', 'confettiEnabled', 'persistenceEnabled', 'soundThresholds', 'confettiThresholds', 'sectionSoundThresholds', 'sectionConfettiThresholds'], (data) => {
            if (data.audioEnabled !== undefined) cachedAudioEnabled = data.audioEnabled;
            if (data.confettiEnabled !== undefined) cachedConfettiEnabled = data.confettiEnabled;
            if (data.persistenceEnabled !== undefined) cachedPersistenceEnabled = data.persistenceEnabled;
            cachedSoundThresholds = (data.soundThresholds && data.soundThresholds.length > 0) ? data.soundThresholds : defaultSoundThresholds;
            cachedConfettiThresholds = (data.confettiThresholds && data.confettiThresholds.length > 0) ? data.confettiThresholds : defaultConfettiThresholds;
            cachedSectionSoundThresholds = (data.sectionSoundThresholds && data.sectionSoundThresholds.length > 0) ? data.sectionSoundThresholds : defaultSectionSoundThresholds;
            cachedSectionConfettiThresholds = (data.sectionConfettiThresholds && data.sectionConfettiThresholds.length > 0) ? data.sectionConfettiThresholds : defaultSectionConfettiThresholds;
        });
    }

    chrome.storage.onChanged.addListener((changes, namespace) => {
        if (namespace !== 'local') return;
        if (changes.audioEnabled) cachedAudioEnabled = changes.audioEnabled.newValue;
        if (changes.confettiEnabled) cachedConfettiEnabled = changes.confettiEnabled.newValue;
        if (changes.persistenceEnabled) cachedPersistenceEnabled = changes.persistenceEnabled.newValue;
        if (changes.soundThresholds) cachedSoundThresholds = changes.soundThresholds.newValue;
        if (changes.confettiThresholds) cachedConfettiThresholds = changes.confettiThresholds.newValue;
        if (changes.sectionSoundThresholds) cachedSectionSoundThresholds = changes.sectionSoundThresholds.newValue;
        if (changes.sectionConfettiThresholds) cachedSectionConfettiThresholds = changes.sectionConfettiThresholds.newValue;
    });

    loadAndCacheSettings();

    /*
     * How hiding works
     *
     * A score report has a few real secrets: the total score and the two
     * section scores for the test you are looking at, plus the total score of
     * each earlier test in the "Additional Scores" list. Each secret is a
     * group, keyed by test date and section, e.g. "Apr 10, 2024::math".
     *
     * Everything that gives a group away belongs to it: the number itself, its
     * score range, projections, the gauge, the "Your Score" bar, skill
     * performance bands, percentiles and the benchmark verdict. Revealing any
     * member reveals the whole group on every page, once.
     *
     * Hiding is done with classes only. The page's own markup is never
     * replaced, so College Board's React app keeps working underneath.
     */

    const MEMBER_SELECTOR = [
        '[data-qc-id$="-score"]',
        '[data-qc-id="ds-ss-tot"]',
        '[data-qc-id*="-range-"]',
        '[data-qc-id*="-projection-"]',
        '[data-qc-id$="-performed"]',
        '.score-list-score',
        '.cb-paragraph4-res',
        '.inner-percentile-value'
    ].join(',');

    // a score, a range ("550-600") or a percentile ("75%", "75th")
    const SCORE_TEXT = /^\d{1,4}(\s*[-–]\s*\d{1,4})?(%|st|nd|rd|th)?$/;
    // "You've met the Math benchmark", "You meet or exceed our ... benchmarks"
    const VERDICT_TEXT = /\byou\b[^.!]*\b(met|meet|exceed|exceeded|below|not)\b[^.!]*\bbenchmarks?\b/i;

    const SECTION_NAMES = {
        total: 'total score',
        rw: 'Reading and Writing score',
        math: 'Math score'
    };

    let revealed = new Set();

    function currentTest() {
        const date = document.querySelector('[data-qc-id$="act-tst-dt"]');
        return date ? date.textContent.trim() : 'latest';
    }

    // rows in "Additional Scores" belong to their own, earlier test
    function listTest(el) {
        const row = el.closest('.container') || el.parentElement;
        const admin = row && [...row.querySelectorAll('p')].find(p => /Admin$/.test(p.textContent.trim()));
        return admin ? admin.textContent.trim().replace(/\s*Admin$/, '') : `list-${el.textContent.trim()}`;
    }

    function sectionFromText(text) {
        if (/Reading/i.test(text)) return 'rw';
        if (/Math/i.test(text)) return 'math';
        if (/Total|(^|-)ts-|tot/i.test(text)) return 'total';
        return null;
    }

    function sectionOf(el) {
        if (el.matches('.score-list-score')) return 'total';
        const qc = el.getAttribute('data-qc-id') || '';
        if (qc) {
            if (/(^|-)ts-|tot|Total/.test(qc)) return 'total';
            if (/Reading/.test(qc)) return 'rw';
            if (/Math/.test(qc)) return 'math';
        }
        const panel = el.closest('[id$="_panel"]');
        if (panel) {
            if (/total/i.test(panel.id)) return 'total';
            if (/reading/i.test(panel.id)) return 'rw';
            if (/math/i.test(panel.id)) return 'math';
        }
        const heading = el.parentElement && el.parentElement.querySelector('h3');
        return heading ? sectionFromText(heading.textContent) : null;
    }

    function keyFor(el, section) {
        const test = el.matches('.score-list-score') ? listTest(el) : currentTest();
        return `${test}::${section}`;
    }

    function isPrimary(el, text) {
        if (!/^\d+$/.test(text)) return false;
        const qc = el.getAttribute('data-qc-id') || '';
        return /-score$/.test(qc) || qc === 'ds-ss-tot' || el.matches('.score-list-score, .cb-paragraph4-res');
    }

    function revealLabel(key) {
        const section = key.split('::')[1];
        return `Reveal ${SECTION_NAMES[section] || 'score'}`;
    }

    // ---- applying state ----

    function setHidden(el, hidden) {
        if (el.classList.contains('sat-box')) {
            el.classList.toggle('sat-concealed', hidden);
            if (hidden) el.setAttribute('title', revealLabel(el.dataset.satKey));
            else el.removeAttribute('title');
            return;
        }
        if (el.classList.contains('sat-verdict')) {
            el.classList.toggle('sat-veiled', hidden);
            return;
        }
        el.classList.toggle('sat-hidden', hidden);
        if (hidden) {
            if (el.dataset.satPrimary && !el.hasAttribute('tabindex')) {
                el.setAttribute('tabindex', '0');
                el.dataset.satAddedTabindex = 'true';
            }
            if (!el.hasAttribute('aria-label')) {
                el.setAttribute('aria-label', revealLabel(el.dataset.satKey));
                el.dataset.satAddedLabel = 'true';
            }
            if (!el.matches('a, button') && !el.hasAttribute('role')) {
                el.setAttribute('role', 'button');
                el.dataset.satAddedRole = 'true';
            }
        } else {
            if (el.dataset.satAddedTabindex) el.removeAttribute('tabindex');
            if (el.dataset.satAddedLabel) el.removeAttribute('aria-label');
            if (el.dataset.satAddedRole) el.removeAttribute('role');
            delete el.dataset.satAddedTabindex;
            delete el.dataset.satAddedLabel;
            delete el.dataset.satAddedRole;
        }
    }

    function verdictIsRevealed(el) {
        return el.dataset.satNeeds.split('|').every(key => revealed.has(key));
    }

    function applyAll() {
        document.querySelectorAll('[data-sat-key]').forEach(el => setHidden(el, !revealed.has(el.dataset.satKey)));
        document.querySelectorAll('.sat-verdict').forEach(el => setHidden(el, !verdictIsRevealed(el)));
    }

    // ---- finding scores ----

    function adoptBox(member, key) {
        const box = member.closest('.speedometer, .progress-bar-container');
        if (!box || box.dataset.satKey === key) return;
        box.dataset.satKey = key;
        box.classList.add('sat-box');
        setHidden(box, !revealed.has(key));
    }

    function scanMembers() {
        document.querySelectorAll(MEMBER_SELECTOR).forEach(el => {
            if (el.children.length > 0) return;
            const text = el.textContent.trim();
            // React can reuse an element for another test's score, so a
            // member is keyed again whenever its number changes
            if (el.dataset.satKey && el.dataset.satText === text) return;
            if (!SCORE_TEXT.test(text)) return;
            const section = sectionOf(el);
            if (!section) return;
            const key = keyFor(el, section);
            el.dataset.satKey = key;
            el.dataset.satText = text;
            if (isPrimary(el, text)) el.dataset.satPrimary = 'true';
            else delete el.dataset.satPrimary;
            setHidden(el, !revealed.has(key));
            adoptBox(el, key);
        });
    }

    // Scores that rendered before the test date were keyed "latest::...";
    // give them the real date once it shows up
    function adoptTestDate() {
        const test = currentTest();
        if (test === 'latest') return;
        let changed = false;
        document.querySelectorAll('[data-sat-key^="latest::"]').forEach(el => {
            el.dataset.satKey = el.dataset.satKey.replace(/^latest::/, `${test}::`);
            changed = true;
        });
        document.querySelectorAll('[data-sat-needs*="latest::"]').forEach(el => {
            el.dataset.satNeeds = el.dataset.satNeeds.replace(/latest::/g, `${test}::`);
            changed = true;
        });
        if (changed) applyAll();
    }

    function scanVerdicts() {
        document.querySelectorAll('p, div').forEach(el => {
            if (el.dataset.satVerdictChecked) return;
            if ([...el.children].some(child => child.tagName !== 'SPAN')) return;
            const text = el.textContent.trim();
            if (!text || text.length > 200) return;
            el.dataset.satVerdictChecked = 'true';
            if (!VERDICT_TEXT.test(text)) return;

            const test = currentTest();
            const sections = [];
            if (/Reading/i.test(text)) sections.push('rw');
            if (/Math/i.test(text)) sections.push('math');
            if (!sections.length) sections.push('total');

            el.dataset.satNeeds = sections.map(s => `${test}::${s}`).join('|');
            el.dataset.satHint = sections.length > 1 ?
                'Shown once both section scores are revealed' :
                `Shown with your ${SECTION_NAMES[sections[0]]}`;
            el.classList.add('sat-verdict');
            setHidden(el, !verdictIsRevealed(el));
        });
    }

    // "...we estimate you'll score between 580-690." The projection is written
    // into a sentence (the tagged copies of the numbers sit beside it, hidden by
    // the page). Cover just the range, keep the sentence.
    function scanSentences() {
        document.querySelectorAll('[data-qc-id$="-projection-low"]').forEach(low => {
            const sentence = low.parentElement && low.parentElement.querySelector('.projected-text');
            if (!sentence || sentence.dataset.satWrapped) return;
            const section = sectionOf(low);
            if (!section) return;
            const key = keyFor(low, section);
            sentence.dataset.satWrapped = 'true';

            const walker = document.createTreeWalker(sentence, NodeFilter.SHOW_TEXT);
            const textNodes = [];
            while (walker.nextNode()) textNodes.push(walker.currentNode);
            textNodes.forEach(node => {
                const match = node.nodeValue.match(/\d{3,4}\s*[-–]\s*\d{3,4}/);
                if (!match) return;
                const numbers = node.splitText(match.index);
                numbers.splitText(match[0].length);
                const cover = document.createElement('span');
                cover.dataset.satKey = key;
                numbers.replaceWith(cover);
                cover.appendChild(numbers);
                setHidden(cover, !revealed.has(key));
            });
        });
    }

    function scan() {
        scanMembers();
        scanSentences();
        scanVerdicts();
        adoptTestDate();
    }

    // ---- revealing ----

    function persist() {
        if (!cachedPersistenceEnabled) return;
        chrome.storage.local.set({
            revealedScores: [...revealed]
        });
    }

    function revealGroup(key, origin, celebrate = true) {
        if (!key || revealed.has(key)) return;
        const rect = origin ? origin.getBoundingClientRect() : null;
        revealed.add(key);
        persist();

        document.querySelectorAll(`[data-sat-key="${CSS.escape(key)}"]`).forEach(el => {
            const wasHidden = el.classList.contains('sat-hidden');
            setHidden(el, false);
            if (wasHidden && celebrate) {
                el.classList.add('sat-wipe');
                // timer, not animationend: elements in closed tabs never animate
                setTimeout(() => el.classList.remove('sat-wipe'), 600);
            }
        });
        document.querySelectorAll('.sat-verdict').forEach(el => setHidden(el, !verdictIsRevealed(el)));

        if (celebrate) celebrateGroup(key, rect);
    }

    function groupScore(key) {
        const primary = document.querySelector(`[data-sat-key="${CSS.escape(key)}"][data-sat-primary]`);
        return primary ? parseInt(primary.textContent.trim(), 10) : NaN;
    }

    function celebrateGroup(key, rect) {
        const score = groupScore(key);
        if (Number.isNaN(score)) return;
        const isTotal = key.endsWith('::total');

        if (cachedAudioEnabled) {
            const thresholds = isTotal ? cachedSoundThresholds : cachedSectionSoundThresholds;
            const match = thresholds.find(t => score >= t.min && score <= t.max);
            if (match && match.sound) {
                const src = match.sound.startsWith('data:') ? match.sound : chrome.runtime.getURL(match.sound);
                audioPlayer.pause();
                audioPlayer.currentTime = 0;
                audioPlayer.src = src;
                const playing = audioPlayer.play();
                if (playing) playing.catch(error => console.error('SAT Score Hider: could not play sound', error));
            }
        }

        if (cachedConfettiEnabled && rect && typeof shootConfetti === 'function') {
            const thresholds = isTotal ? cachedConfettiThresholds : cachedSectionConfettiThresholds;
            const match = thresholds.find(t => score >= t.min && score <= t.max);
            const amounts = {
                low: { particleCount: 50, spread: 60 },
                medium: { particleCount: 100, spread: 100 },
                high: { particleCount: 200, spread: 160 }
            };
            if (match && amounts[match.amount]) {
                shootConfetti(rect.left + rect.width / 2, rect.top + rect.height / 2, amounts[match.amount]);
            }
        }
    }

    function showAllScores() {
        const keys = new Set([...document.querySelectorAll('[data-sat-key]')].map(el => el.dataset.satKey));
        keys.forEach(key => revealGroup(key, null, false));
    }

    function hideAllScores() {
        audioPlayer.pause();
        revealed = new Set();
        chrome.storage.local.set({
            revealedScores: []
        });
        applyAll();
    }

    // capture phase, so the page's own handlers (and the gauge needle that sits
    // on top of the number) never swallow the click
    document.addEventListener('click', (e) => {
        const target = e.target.closest && e.target.closest('.sat-hidden, .sat-concealed');
        if (!target) return;
        e.preventDefault();
        e.stopPropagation();
        revealGroup(target.dataset.satKey, target);
    }, true);

    document.addEventListener('keydown', (e) => {
        const target = e.target.closest && e.target.closest('.sat-hidden');
        if (target && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            revealGroup(target.dataset.satKey, target);
            return;
        }
        if (e.ctrlKey && e.shiftKey && e.key === 'S') {
            e.preventDefault();
            showAllScores();
        } else if (e.ctrlKey && e.shiftKey && e.key === 'H') {
            e.preventDefault();
            hideAllScores();
        }
    }, true);

    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === 'showAll') showAllScores();
        else if (request.action === 'hideAll') hideAllScores();
        else if (request.action === 'getStatus') {
            const hidden = document.querySelectorAll('.sat-hidden').length;
            const total = document.querySelectorAll('[data-sat-key]:not(.sat-box)').length;
            sendResponse({
                hiddenCount: hidden,
                visibleCount: total - hidden,
                totalCount: total
            });
            return;
        }
        // answer straight away so the popup can refresh its status
        sendResponse({ ok: true });
    });

    // ---- startup ----

    // hide everything straight away; stored reveals are applied once loaded
    scan();

    chrome.storage.local.get(['revealedScores', 'persistenceEnabled'], (data) => {
        if (data.persistenceEnabled !== undefined) cachedPersistenceEnabled = data.persistenceEnabled;
        if (cachedPersistenceEnabled && Array.isArray(data.revealedScores)) {
            data.revealedScores.forEach(key => revealed.add(key));
        }
        applyAll();
    });

    // React renders after this script runs. Scan in the next frame, before the
    // browser paints, so new scores never flash on screen.
    let scanQueued = false;
    new MutationObserver(() => {
        if (scanQueued) return;
        scanQueued = true;
        requestAnimationFrame(() => {
            scanQueued = false;
            scan();
        });
    }).observe(document.documentElement, {
        childList: true,
        subtree: true,
        characterData: true
    });

})();
