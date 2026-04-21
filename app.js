// ==========================================
// Productivity JABIL DR - UI Prototype
// ==========================================

const globalHours = [
    "07:00 - 08:00", "08:00 - 09:00", "09:00 - 10:00", "10:00 - 11:00", 
    "11:00 - 12:00", "12:00 - 13:00", "13:00 - 14:00", "14:00 - 15:00", 
    "15:00 - 16:00", "16:00 - 17:00", "17:00 - 18:00", "18:00 - 19:00",
    "19:00 - 20:00", "20:00 - 21:00", "21:00 - 22:00", "22:00 - 23:00", "23:00 - 00:00"
];

const defaultTechs = [
    { id: "JB-001", name: "Juan Pérez", pin: "" },
    { id: "JB-002", name: "María Gómez", pin: "" }
];

// --- Global Data ---
let appTechnicians = [];
let productivityData = {};
let productivityChartInstance = null;

// ------------------------------------------
// Cloud Logic (Firebase)
// ------------------------------------------

async function setupCloudSync() {
    // Primero cargar de localStorage por si acaso (fallback rápido)
    appTechnicians = JSON.parse(localStorage.getItem('jabil_techs_list')) || defaultTechs;
    productivityData = JSON.parse(localStorage.getItem('jabil_proto_data')) || {};

    if (!window.db) {
        console.warn("Firebase no detectado o no configurado. Operando en modo local.");
        return;
    }

    // Escuchar cambios en Técnicos en TIEMPO REAL
    db.ref('techs').on('value', (snapshot) => {
        const data = snapshot.val();
        if (data && Array.isArray(data)) {
            appTechnicians = data;
            localStorage.setItem('jabil_techs_list', JSON.stringify(appTechnicians));
            if(window.refreshTechSelect) window.refreshTechSelect();
            if(window.renderAdminTable) window.renderAdminTable();
            renderDashboard();
        }
    });

    // Escuchar cambios en Productividad en TIEMPO REAL
    db.ref('productivity').on('value', (snapshot) => {
        const data = snapshot.val();
        if (data) {
            productivityData = data;
            localStorage.setItem('jabil_proto_data', JSON.stringify(productivityData));
            updateTotalGlobal();
            if(document.getElementById('dashboard-view').classList.contains('active')) renderDashboard();
            if(document.getElementById('grafica-view').classList.contains('active')) renderChart();
        }
    });
}

async function saveProductivityDataToServer() {
    localStorage.setItem('jabil_proto_data', JSON.stringify(productivityData));
    if (window.db) {
        db.ref('productivity').set(productivityData).catch(err => console.error("Error al guardar en la nube:", err));
    }
}

async function saveTechsToServer() {
    localStorage.setItem('jabil_techs_list', JSON.stringify(appTechnicians));
    if (window.db) {
        db.ref('techs').set(appTechnicians).catch(err => console.error("Error al guardar técnicos en la nube:", err));
    }
}

// ------------------------------------------
// Setup & Clock logic
// ------------------------------------------

document.addEventListener('DOMContentLoaded', async () => {
    // BOOT UP REAL TIME
    await setupCloudSync();

    updateDate();
    initNavigation();
    initForm();
    initAdmin(); 

    if (localStorage.getItem('jabil_theme') === 'dark') {
        document.body.setAttribute('data-theme', 'dark');
    }

    renderDashboard();
});

function getFilteredItems(techId, hour) {
    const startStr = document.getElementById('filter-date-start').value;
    const endStr = document.getElementById('filter-date-end').value;
    let combinedItems = [];
    
    Object.keys(productivityData).forEach(dateStr => {
        if (dateStr >= startStr && dateStr <= endStr) {
            if (productivityData[dateStr] && productivityData[dateStr][techId]) {
                let items = productivityData[dateStr][techId][hour];
                if (typeof items === 'number') {
                    items = Array(items).fill({serial: "Registro Previo", timestamp: dateStr});
                }
                if (Array.isArray(items)) {
                    combinedItems.push(...items);
                }
            }
        }
    });

    return combinedItems;
}

function updateDate() {
    const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    const dateDisplay = document.getElementById('current-date');
    if(dateDisplay) dateDisplay.textContent = new Date().toLocaleDateString('es-DO', options);
    
    // Init Date Pickers
    const startEl = document.getElementById('filter-date-start');
    const endEl = document.getElementById('filter-date-end');
    const nowStr = new Date().toISOString().split('T')[0];
    
    if(startEl && !startEl.value) startEl.value = nowStr;
    if(endEl && !endEl.value) endEl.value = nowStr;

    [startEl, endEl].forEach(el => {
        if(el) {
            el.addEventListener('change', () => {
                 updateTotalGlobal();
                 if(document.getElementById('dashboard-view').classList.contains('active')) renderDashboard();
                 if(document.getElementById('grafica-view').classList.contains('active')) renderChart();
            });
        }
    });

    initClock();
    
    // Bind export excel
    const btnExport = document.getElementById('btn-export-excel');
    if(btnExport) {
        btnExport.addEventListener('click', exportToExcel);
    }
    
    // Theme toggle
    const themeToggle = document.getElementById('theme-toggle');
    if(themeToggle) {
        themeToggle.addEventListener('click', () => {
            const isDark = document.body.getAttribute('data-theme') === 'dark';
            if(isDark) {
                document.body.removeAttribute('data-theme');
                localStorage.setItem('jabil_theme', 'light');
                themeToggle.innerHTML = '<i class="fa-solid fa-moon"></i>';
            } else {
                document.body.setAttribute('data-theme', 'dark');
                localStorage.setItem('jabil_theme', 'dark');
                themeToggle.innerHTML = '<i class="fa-solid fa-sun"></i>';
            }
            if(document.getElementById('grafica-view').classList.contains('active')) {
                renderChart();
            }
        });
        
        // Init theme
        if(localStorage.getItem('jabil_theme') === 'dark') {
            document.body.setAttribute('data-theme', 'dark');
            themeToggle.innerHTML = '<i class="fa-solid fa-sun"></i>';
        }
    }
}

function initClock() {
    const clockDisp = document.getElementById('live-clock-display');
    if(clockDisp) {
        setInterval(() => {
            const now = new Date();
            clockDisp.textContent = now.toLocaleTimeString('es-DO', { hour12: false });
        }, 1000);
    }
}

// ------------------------------------------
// Navigation (Sidebar & Tabs)
// ------------------------------------------
function initNavigation() {
    const navBtns = document.querySelectorAll('.nav-btn');
    const views = document.querySelectorAll('.view');
    
    // --- Admin Auth System ---
    let authCallback = null;
    const modal = document.getElementById('admin-auth-modal');
    const passInput = document.getElementById('admin-password-input');
    
    function showAdminAuthModal(onSuccess) {
        authCallback = onSuccess;
        passInput.value = '';
        
        const storedPass = localStorage.getItem('jabil_admin_password');
        if (!storedPass) {
            document.getElementById('auth-modal-desc').textContent = "Crea una nueva Clave Maestra ahora para proteger esta área:";
            document.getElementById('btn-auth-submit').innerHTML = '<i class="fa-solid fa-save"></i> Crear y Entrar';
        } else {
            document.getElementById('auth-modal-desc').textContent = "Ingresa la Clave Maestra de Administrador.";
            document.getElementById('btn-auth-submit').innerHTML = '<i class="fa-solid fa-unlock"></i> Desbloquear';
        }
        
        modal.classList.add('active');
        setTimeout(() => passInput.focus(), 100);
    }
    
    const cancelAuthBtn = document.getElementById('btn-auth-cancel');
    if(cancelAuthBtn) {
        cancelAuthBtn.addEventListener('click', () => {
            modal.classList.remove('active');
        });
    }
    
    function attemptAuth() {
        const inputVal = passInput.value;
        const storedPass = localStorage.getItem('jabil_admin_password');
        
        if (!storedPass) {
            if (inputVal && inputVal.length >= 3) {
                localStorage.setItem('jabil_admin_password', inputVal);
                modal.classList.remove('active');
                if(authCallback) authCallback();
            } else {
                alert("Por favor ingresa una clave válida (mínimo 3 caracteres).");
            }
        } else {
            if (inputVal === storedPass) {
                modal.classList.remove('active');
                if(authCallback) authCallback();
            } else {
                alert("Clave incorrecta. Acceso denegado.");
                passInput.value = '';
                passInput.focus();
            }
        }
    }

    const submitAuthBtn = document.getElementById('btn-auth-submit');
    if(submitAuthBtn) submitAuthBtn.addEventListener('click', attemptAuth);
    
    if(passInput) {
        passInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') attemptAuth();
        });
    }

    const activateNavigation = (btn, targetId) => {
        navBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        views.forEach(v => v.classList.remove('active'));
        document.getElementById(targetId).classList.add('active');

        if (targetId === 'dashboard-view') {
            renderDashboard();
        }
        if (targetId === 'grafica-view') {
            renderChart();
        }
    };

    navBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-target');
            
            if (targetId === 'tecnicos-view') {
                showAdminAuthModal(() => {
                    activateNavigation(btn, targetId);
                });
            } else {
                activateNavigation(btn, targetId);
            }
        });
    });
}

// ------------------------------------------
// Form Logic
// ------------------------------------------

let techAuthCb = null;
let techCancelCb = null;
let authTargetPin = null;

function showTechAuthModal(techObj, onSuccess, onCancel) {
    const tModal = document.getElementById('tech-auth-modal');
    const tInput = document.getElementById('tech-password-input');
    
    if(!tModal) return;
    
    techAuthCb = onSuccess;
    techCancelCb = onCancel;
    authTargetPin = techObj.pin;

    tInput.value = '';
    document.getElementById('tech-auth-desc').textContent = `Hola ${techObj.name}, ingresa tu PIN.`;
    tModal.classList.add('active');
    setTimeout(() => tInput.focus(), 100);
}

// Bind once globally
document.addEventListener('DOMContentLoaded', () => {
    const tModal = document.getElementById('tech-auth-modal');
    if(!tModal) return;
    
    const tInput = document.getElementById('tech-password-input');
    
    document.getElementById('btn-tech-cancel').addEventListener('click', () => {
        tModal.classList.remove('active');
        if(techCancelCb) techCancelCb();
    });

    function attemptTechAuth() {
        if(tInput.value === authTargetPin) {
            tModal.classList.remove('active');
            if(techAuthCb) techAuthCb();
        } else {
            alert('PIN incorrecto. Denegado.');
            tInput.value = '';
            tInput.focus();
        }
    }

    document.getElementById('btn-tech-submit').addEventListener('click', attemptTechAuth);
    tInput.addEventListener('keypress', (e) => {
        if(e.key === 'Enter') attemptTechAuth();
    });
});

function initForm() {
    const techSelect = document.getElementById('tech-select');
    const form = document.getElementById('registro-form');

    window.refreshTechSelect = () => {
        if(!techSelect) return;
        const currentVal = techSelect.value;
        techSelect.innerHTML = '<option value="" disabled selected>Selecciona un técnico</option>';
        appTechnicians.forEach(t => {
            const opt = document.createElement('option');
            opt.value = t.id;
            opt.textContent = `${t.name}`;
            techSelect.appendChild(opt);
        });
        if(currentVal) techSelect.value = currentVal;
    };
    
    window.refreshTechSelect();

    let isAuthenticating = false;
    techSelect.addEventListener('change', (e) => {
        if(isAuthenticating) return;
        const selectedId = techSelect.value;
        const tech = appTechnicians.find(t => t.id === selectedId);
        
        if (tech && tech.pin) {
            isAuthenticating = true;
            showTechAuthModal(tech, () => {
                isAuthenticating = false;
                document.getElementById('scanner-input').focus();
            }, () => {
                isAuthenticating = false;
                techSelect.value = ''; 
            });
        }
    });

    const autoDetectHour = () => {
        const now = new Date();
        const currentH = now.getHours().toString().padStart(2, '0');
        const nextH = (now.getHours() + 1).toString().padStart(2, '0');
        return `${currentH}:00 - ${nextH === '24' ? '00' : nextH}:00`;
    };

    const numInput = document.getElementById('repairs-input');
    const decreaseBtn = document.querySelector('.decrease');
    const increaseBtn = document.querySelector('.increase');

    if(decreaseBtn) {
        decreaseBtn.addEventListener('click', () => {
            if (numInput.value > 1) numInput.value = parseInt(numInput.value) - 1;
        });
    }
    if(increaseBtn) {
        increaseBtn.addEventListener('click', () => {
            numInput.value = parseInt(numInput.value) + 1;
        });
    }

    const scannerInput = document.getElementById('scanner-input');
    if(scannerInput) {
        scannerInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                const scannedVal = scannerInput.value.trim();
                if (!scannedVal) return;

                const foundTech = appTechnicians.find(t => t.id === scannedVal);
                if(foundTech) {
                    if(foundTech.pin) {
                        showTechAuthModal(foundTech, () => {
                            techSelect.value = foundTech.id;
                            scannerInput.value = '';
                            scannerInput.focus();
                        }, () => {
                            scannerInput.value = '';
                        });
                    } else {
                        techSelect.value = foundTech.id;
                        scannerInput.value = '';
                        scannerInput.focus();
                    }
                    return;
                }

                const techId = techSelect.value;
                if (!techId) {
                    alert('Escanea el código de tu gafete primero, o selecciona tu nombre en la lista.');
                    scannerInput.value = '';
                    return;
                }

                let autoHour = autoDetectHour();
                submitProductivity(techId, autoHour, [scannedVal]);
                scannerInput.value = '';
                scannerInput.focus();
                
                scannerInput.style.backgroundColor = 'rgba(34, 197, 94, 0.2)';
                setTimeout(() => scannerInput.style.backgroundColor = '', 300);
            }
        });
    }

    if(form) {
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            
            const techId = techSelect.value;
            const value = parseInt(numInput.value);

            if (!techId) {
                alert('Por favor selecciona un técnico.');
                return;
            }

            if(value > 0) {
                let autoHour = autoDetectHour();
                const serials = Array(value).fill("Registro Manual");
                submitProductivity(techId, autoHour, serials);
                numInput.value = 1; 
                if(scannerInput) {
                    scannerInput.value = '';
                    scannerInput.focus();
                }
                
                const btn = form.querySelector('.btn-primary');
                const originalText = btn.innerHTML;
                btn.innerHTML = '<i class="fa-solid fa-check"></i> ¡Guardado!';
                btn.style.background = '#22c55e';
                btn.style.color = '#fff';
                
                setTimeout(() => {
                    btn.innerHTML = originalText;
                    btn.style.background = '';
                    btn.style.color = '';
                }, 1500);
            } else {
                alert("La cantidad debe ser mayor a 0 si usas el botón manual.");
            }
        });
    }
}

function submitProductivity(techId, hour, newSerialsArray) {
    const timeNow = new Date();
    const currentDayStr = timeNow.toISOString().split('T')[0];

    if (!productivityData[currentDayStr]) productivityData[currentDayStr] = {};
    if (!productivityData[currentDayStr][techId]) productivityData[currentDayStr][techId] = {};
    if (!productivityData[currentDayStr][techId][hour]) productivityData[currentDayStr][techId][hour] = [];
    
    const formattedTimestamp = `${timeNow.getFullYear()}-${(timeNow.getMonth()+1).toString().padStart(2, '0')}-${timeNow.getDate().toString().padStart(2, '0')} ${timeNow.getHours().toString().padStart(2, '0')}:${timeNow.getMinutes().toString().padStart(2, '0')}:${timeNow.getSeconds().toString().padStart(2, '0')}`;

    const objectArray = newSerialsArray.map(str => ({
        serial: str,
        timestamp: formattedTimestamp
    }));

    productivityData[currentDayStr][techId][hour].push(...objectArray);

    updateTotalGlobal();
    saveProductivityDataToServer();
}

function exportToExcel() {
    const startStr = document.getElementById('filter-date-start').value;
    const endStr = document.getElementById('filter-date-end').value;

    let csvContent = "";
    csvContent += "\uFEFF"; 
    csvContent += "Fecha,Técnico,ID_Tecnico,Hora_Bloque,Serial_Unidad,Fecha_Hora_Exacta\n";
    
    let hasData = false;
    
    Object.keys(productivityData).forEach(dateStr => {
        if(dateStr >= startStr && dateStr <= endStr) {
            Object.keys(productivityData[dateStr]).forEach(techId => {
                const techName = appTechnicians.find(t => t.id === techId)?.name || techId;
                Object.keys(productivityData[dateStr][techId]).forEach(hour => {
                    let items = productivityData[dateStr][techId][hour];
                    if (typeof items === 'number') {
                        items = Array(items).fill({serial: "Registro Previo", timestamp: dateStr});
                    }
                    if(Array.isArray(items)) {
                        items.forEach(item => {
                            let serial = typeof item === 'string' ? item : item.serial;
                            let ts = typeof item === 'string' ? dateStr : item.timestamp;
                            csvContent += `"${dateStr}","${techName}","${techId}","${hour}","${serial}","${ts}"\n`;
                            hasData = true;
                        });
                    }
                });
            });
        }
    });

    if(!hasData) {
        alert("No hay datos registrados en el rango de fechas seleccionado.");
        return;
    }

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `Reporte_Productividad_${startStr}_al_${endStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

// ------------------------------------------
// Admin (Techs) Logic
// ------------------------------------------
function initAdmin() {
    const adminBody = document.getElementById('tech-admin-body');
    const form = document.getElementById('add-tech-form');
    let editingTechIndex = -1;

    window.renderAdminTable = () => {
        if(!adminBody) return;
        adminBody.innerHTML = '';
        appTechnicians.forEach((t, index) => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${t.id}</td>
                <td>${t.name}</td>
                <td><span style="font-family:monospace; background:var(--theme-alpha-05); padding:4px 8px; border-radius:4px;">${t.pin || 'Sin PIN'}</span></td>
                <td>
                    <button class="btn-primary" style="padding:6px 12px; font-size:0.85rem; width:auto; border-radius:4px; margin:0 5px;" onclick="editTech(${index})" title="Editar"><i class="fa-solid fa-pen"></i></button>
                    <button class="btn-danger" onclick="deleteTech(${index})" title="Eliminar"><i class="fa-solid fa-trash"></i></button>
                </td>
            `;
            adminBody.appendChild(tr);
        });
    };

    window.deleteTech = (index) => {
        if(confirm(`¿Seguro que deseas eliminar a ${appTechnicians[index].name}?`)) {
            appTechnicians.splice(index, 1);
            saveTechsToServer();
            window.renderAdminTable();
        }
    };

    window.cancelEditTech = () => {
        editingTechIndex = -1;
        document.getElementById('new-tech-id').value = '';
        document.getElementById('new-tech-id').disabled = false;
        document.getElementById('new-tech-name').value = '';
        document.getElementById('new-tech-pin').value = '';
        
        const saveBtn = document.getElementById('btn-add-tech');
        saveBtn.innerHTML = '<i class="fa-solid fa-plus"></i>';
        saveBtn.style.background = '';
        
        const cancelBtn = document.getElementById('btn-cancel-edit');
        if(cancelBtn) cancelBtn.remove();
    };

    window.editTech = (index) => {
        editingTechIndex = index;
        const tech = appTechnicians[index];
        document.getElementById('new-tech-id').value = tech.id;
        document.getElementById('new-tech-id').disabled = true; 
        document.getElementById('new-tech-name').value = tech.name;
        document.getElementById('new-tech-pin').value = tech.pin || '';
        
        const saveBtn = document.getElementById('btn-add-tech');
        saveBtn.innerHTML = '<i class="fa-solid fa-check"></i> Act.';
        saveBtn.style.background = '#f59e0b';
        
        if(!document.getElementById('btn-cancel-edit')) {
            const cancelBtn = document.createElement('button');
            cancelBtn.id = 'btn-cancel-edit';
            cancelBtn.className = 'btn-danger';
            cancelBtn.style.margin = '0';
            cancelBtn.style.width = 'auto';
            cancelBtn.style.padding = '12px 20px';
            cancelBtn.innerHTML = '<i class="fa-solid fa-times"></i>';
            cancelBtn.type = 'button';
            cancelBtn.onclick = window.cancelEditTech;
            form.appendChild(cancelBtn);
        }
    };

    if(form) {
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const id = document.getElementById('new-tech-id').value.trim();
            const name = document.getElementById('new-tech-name').value.trim();
            const pin = document.getElementById('new-tech-pin').value.trim();

            if (editingTechIndex >= 0) {
                appTechnicians[editingTechIndex].name = name;
                appTechnicians[editingTechIndex].pin = pin;
                window.cancelEditTech(); 
            } else {
                if(appTechnicians.find(t => t.id === id)) {
                    alert("Este ID ya existe.");
                    return;
                }
                appTechnicians.push({ id, name, pin });
                document.getElementById('new-tech-id').value = '';
                document.getElementById('new-tech-name').value = '';
                document.getElementById('new-tech-pin').value = '';
            }

            saveTechsToServer();
            window.renderAdminTable();
            window.refreshTechSelect();
            renderDashboard();
        });
    }

    window.renderAdminTable();
}

// ------------------------------------------
// rendering Dashboard
// ------------------------------------------
function renderDashboard() {
    const tableHeader = document.getElementById('table-header-row');
    const tableBody = document.getElementById('dashboard-table-body');
    if(!tableHeader || !tableBody) return;

    const hours = globalHours;
    const techsInShift = appTechnicians;

    let headerHTML = '<th>Técnico</th>';
    hours.forEach(h => {
        headerHTML += `<th>${h}</th>`;
    });
    headerHTML += '<th class="total-col">Total</th>';
    tableHeader.innerHTML = headerHTML;

    let bodyHTML = '';
    techsInShift.forEach(tech => {
        let rowTotal = 0;
        bodyHTML += `<tr><td>${tech.name}</td>`;

        hours.forEach(hour => {
            let items = getFilteredItems(tech.id, hour);
            let val = items.length;
            rowTotal += val;
            
            const cellClass = val > 0 ? 'val-cell has-data' : 'val-cell zero';
            bodyHTML += `<td class="${cellClass}">${val > 0 ? val : '-'}</td>`;
        });

        bodyHTML += `<td class="val-cell total-col">${rowTotal}</td></tr>`;
    });

    tableBody.innerHTML = bodyHTML;
    updateTotalGlobal();
}

function updateTotalGlobal() {
    let globalTotal = 0;
    const startStr = document.getElementById('filter-date-start').value;
    const endStr = document.getElementById('filter-date-end').value;

    Object.keys(productivityData).forEach(dateStr => {
        if(dateStr >= startStr && dateStr <= endStr) {
            Object.values(productivityData[dateStr]).forEach(techData => {
                Object.values(techData).forEach(items => {
                    if (typeof items === 'number') {
                        globalTotal += items;
                    } else if (Array.isArray(items)) {
                        globalTotal += items.length;
                    }
                });
            });
        }
    });

    const totalHoyEl = document.getElementById('total-hoy');
    if(totalHoyEl) totalHoyEl.textContent = globalTotal;
}

// ------------------------------------------
// chart.js Logic
// ------------------------------------------
function renderChart() {
    const canvas = document.getElementById('productivityChart');
    if(!canvas) return;
    const ctx = canvas.getContext('2d');
    
    const allHours = globalHours;
    const datasets = [];

    const colorPalette = [
        ['rgba(99, 102, 241, 0.8)', 'rgba(99, 102, 241, 0.2)'],
        ['rgba(6, 182, 212, 0.8)', 'rgba(6, 182, 212, 0.2)'],
        ['rgba(16, 185, 129, 0.8)', 'rgba(16, 185, 129, 0.2)'],
        ['rgba(245, 158, 11, 0.8)', 'rgba(245, 158, 11, 0.2)'],
        ['rgba(236, 72, 153, 0.8)', 'rgba(236, 72, 153, 0.2)'],
        ['rgba(139, 92, 246, 0.8)', 'rgba(139, 92, 246, 0.2)']
    ];

    appTechnicians.forEach((tech, index) => {
        const tData = [];
        allHours.forEach(hour => {
            const items = getFilteredItems(tech.id, hour);
            tData.push(items.length);
        });

        const colorPair = colorPalette[index % colorPalette.length];
        
        datasets.push({
            label: tech.name,
            data: tData,
            backgroundColor: colorPair[0],
            borderColor: colorPair[0],
            borderWidth: 1,
            borderRadius: 4
        });
    });

    if (productivityChartInstance) {
        productivityChartInstance.destroy();
    }

    const isDark = document.body.getAttribute('data-theme') === 'dark';
    Chart.defaults.color = isDark ? "#94a3b8" : "#64748b";

    productivityChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: allHours.map(h => h.split(' ')[0]),
            datasets: datasets
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                tooltip: {
                    mode: 'index',
                    intersect: false
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: { precision: 0 }
                }
            }
        }
    });
}
