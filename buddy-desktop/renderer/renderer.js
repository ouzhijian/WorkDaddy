(function () {
  var data = { accounts: [], theme: 'light' };

  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function streakOf(dates) {
    if (!dates || !dates.length) return 0;
    var set = {};
    dates.forEach(function (x) { set[x] = 1; });
    var n = 0, d = new Date();
    if (!set[todayKey()]) d.setDate(d.getDate() - 1);
    while (true) {
      var k = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
      if (!set[k]) break;
      n++;
      d.setDate(d.getDate() - 1);
    }
    return n;
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var toastTimer;
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show') }, 1800);
  }
  function save() { window.buddyApi.saveData(data); }
  function focusAddForm() {
    try { window.focus(); } catch (e) { /* ignore */ }
    setTimeout(function () {
      var el = document.getElementById('acName');
      if (el) el.focus();
    }, 50);
  }

  function shortUid(uid) { return uid ? uid.slice(0, 8) + '…' : ''; }
  function accountById(id) {
    return data.accounts.filter(function (a) { return a.id === id; })[0];
  }

  // 只保存官方客户端自己生成的身份目录名（不是 Token），用来核对账号有没有绑对窗口
  function applyBinding(id, uid, silent) {
    var acc = accountById(id);
    if (!acc || acc.uid === uid) return;
    var dup = data.accounts.filter(function (a) { return a.id !== id && a.uid && a.uid === uid; })[0];
    acc.uid = uid;
    save(); renderAll();
    if (!silent && uid) {
      if (dup) toast('⚠ 这个登录身份已属于【' + dup.name + '】请在该窗口退出后登录【' + acc.name + '】');
      else toast('【' + acc.name + '】已绑定登录身份');
    }
  }

  function pollBinding(id, left) {
    if (left <= 0) return;
    window.buddyApi.getBinding(id).then(function (uid) {
      var acc = accountById(id);
      if (!acc) return;
      if (uid !== acc.uid) applyBinding(id, uid, false);
      if (!uid) setTimeout(function () { pollBinding(id, left - 1); }, 3000);
    }).catch(function () {});
  }

  function launchAccount(id, name, fromAdd) {
    if (!id) { toast('请先添加一个账号'); return; }
    toast(fromAdd ? ('账号已添加，请在弹出的窗口登录【' + name + '】') : ('正在打开【' + name + '】的专属客户端…'));
    window.buddyApi.launchAccount(id, name).then(function (r) {
      if (r && r.ok) {
        if (r.uid) applyBinding(id, r.uid, false);
        if (r.reused) toast('已切到【' + name + '】的客户端窗口');
        else toast('【' + name + '】已启动（管理员权限）· 首次请在这个窗口登录该账号');
        pollBinding(id, 20);
      } else {
        toast((r && r.msg) || '启动失败，请到「关于」页检查客户端路径');
      }
    });
  }

  function renderBoard() {
    var board = document.getElementById('board');
    board.innerHTML = '';
    var tk = todayKey(), done = 0;
    var uidCount = {};
    data.accounts.forEach(function (a) { if (a.uid) uidCount[a.uid] = (uidCount[a.uid] || 0) + 1; });
    if (!data.accounts.length) {
      board.innerHTML = '<div class="empty">还没有账号，去「账号管理」添加吧</div>';
    } else {
      data.accounts.forEach(function (a) {
        var signed = (a.dates || []).indexOf(tk) >= 0;
        if (signed) done++;
        var phoneLine = a.phone ? '📱 ' + esc(a.phone) : (a.note ? esc(a.note) : '&nbsp;');
        var dupOther = a.uid && uidCount[a.uid] > 1
          ? data.accounts.filter(function (x) { return x.id !== a.id && x.uid === a.uid; })[0]
          : null;
        var bindClass = (a.uid && !dupOther) ? 'ok' : 'warn';
        var bindText = dupOther ? ('⚠ 与【' + esc(dupOther.name) + '】绑了同一身份')
          : (a.uid ? ('🔗 已绑定 · ' + esc(shortUid(a.uid))) : '⚠ 未绑定 · 首次请在打开的窗口登录');
        var card = document.createElement('div');
        card.className = 'sign-card ' + (signed ? 'done' : 'pending');
        card.innerHTML =
          '<div class="nm">' + esc(a.name) +
            (signed ? '<span class="badge done">已签</span>' : '<span class="badge pending">待签</span>') +
          '</div>' +
          '<div class="note">' + phoneLine + '</div>' +
          '<div class="bind ' + bindClass + '">' + bindText + '</div>' +
          '<div class="cardops">' +
            '<button class="btn open" data-launch="' + esc(a.id) + '" data-launchname="' + esc(a.name) + '">打开此账号</button>' +
            '<button class="btn ' + (signed ? 'ok' : '') + '" data-sign="' + esc(a.id) + '">' + (signed ? '已签✓ 撤销' : '标记签到') + '</button>' +
            '<button class="btn sm ghost" data-rebind="' + esc(a.id) + '">刷新绑定</button>' +
            (a.uid ? '<button class="btn sm danger" data-unbind="' + esc(a.id) + '">解绑</button>' : '') +
          '</div>' +
          '<div class="streak-mini">连续 ' + streakOf(a.dates) + ' 天 · 累计 ' + (a.dates || []).length + ' 次</div>';
        board.appendChild(card);
      });
    }
    document.getElementById('stTotal').textContent = data.accounts.length;
    document.getElementById('stDone').textContent = done;
    document.getElementById('stPending').textContent = data.accounts.length - done;
    document.getElementById('siProgress').textContent = done + ' / ' + data.accounts.length + ' 已签';
  }

  function renderAccounts() {
    var list = document.getElementById('acList');
    list.innerHTML = '';
    if (!data.accounts.length) {
      list.innerHTML = '<div class="empty">还没有账号</div>';
      return;
    }
    data.accounts.forEach(function (a) {
      var el = document.createElement('div');
      el.className = 'item';
      var meta = [];
      if (a.phone) meta.push('📱 ' + esc(a.phone));
      meta.push(a.uid ? '已绑定 ' + shortUid(a.uid) : '未绑定');
      meta.push('连续 ' + streakOf(a.dates) + ' 天');
      meta.push('累计 ' + (a.dates || []).length + ' 次');
      el.innerHTML =
        '<div class="body"><div class="t">' + esc(a.name) + '</div>' +
        '<div class="meta">' + meta.join(' · ') + (a.note ? ' · ' + esc(a.note) : '') + '</div></div>' +
        '<div class="ops">' +
        (a.phone ? '<button class="btn sm ghost" data-copyphone="' + esc(a.phone) + '">复制号</button>' : '') +
        '<button class="btn sm danger" data-del="' + esc(a.id) + '">删除</button></div>';
      list.appendChild(el);
    });
  }

  function renderAll() { renderBoard(); renderAccounts(); }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', data.theme || 'light');
    document.querySelectorAll('.theme').forEach(function (t) {
      t.classList.toggle('active', t.dataset.theme === data.theme);
    });
  }

  // 顶部启动按钮
  document.getElementById('launchBtn').addEventListener('click', function () {
    if (!data.accounts.length) { toast('请先在「账号管理」添加账号'); return; }
    var first = data.accounts[0];
    launchAccount(first.id, first.name);
  });

  // 标签切换
  document.getElementById('tabs').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-view]');
    if (!b) return;
    var v = b.dataset.view;
    document.querySelectorAll('#tabs button').forEach(function (x) { x.classList.toggle('active', x === b); });
    document.querySelectorAll('.view').forEach(function (x) { x.classList.toggle('active', x.id === 'view-' + v); });
  });

  // 主题
  document.querySelectorAll('.theme').forEach(function (t) {
    t.addEventListener('click', function () {
      data.theme = t.dataset.theme;
      applyTheme(); save();
    });
  });

  // 添加账号
  function addAccount() {
    var el = document.getElementById('acName'), v = el.value.trim();
    if (!v) { toast('请输入账号名称'); return; }
    var newId = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    data.accounts.push({
      id: newId,
      name: v,
      phone: document.getElementById('acPhone').value.trim(),
      note: document.getElementById('acNote').value.trim(),
      dates: []
    });
    el.value = '';
    document.getElementById('acPhone').value = '';
    document.getElementById('acNote').value = '';
    save(); renderAll();
    launchAccount(newId, v, true);
  }
  document.getElementById('acAdd').addEventListener('click', addAccount);
  ['acName', 'acPhone', 'acNote'].forEach(function (id) {
    document.getElementById(id).addEventListener('keydown', function (e) {
      if (e.key === 'Enter') addAccount();
    });
  });

  // 全局点击委托：启动 / 签到 / 复制号 / 删除
  document.addEventListener('click', function (e) {
    var launchBtn = e.target.closest('button[data-launch]');
    if (launchBtn) { launchAccount(launchBtn.dataset.launch, launchBtn.dataset.launchname); return; }

    var unbindBtn = e.target.closest('button[data-unbind]');
    if (unbindBtn) {
      var uidAcc = accountById(unbindBtn.dataset.unbind);
      if (uidAcc && confirm('清除【' + uidAcc.name + '】的绑定记录？\n请在对应客户端退出登录后，用正确账号重新登录。')) {
        uidAcc.uid = '';
        save(); renderAll(); toast('已清除绑定');
      }
      return;
    }

    var rebindBtn = e.target.closest('button[data-rebind]');
    if (rebindBtn) {
      var rid = rebindBtn.dataset.rebind;
      window.buddyApi.getBinding(rid).then(function (uid) {
        applyBinding(rid, uid, false);
        if (!uid) toast('该窗口还没有登录身份，请先在客户端登录');
      });
      return;
    }

    var signBtn = e.target.closest('button[data-sign]');
    if (signBtn) {
      var id = signBtn.dataset.sign;
      var acc = data.accounts.filter(function (a) { return a.id === id; })[0];
      if (!acc) return;
      acc.dates = acc.dates || [];
      var tk = todayKey(), idx = acc.dates.indexOf(tk);
      if (idx >= 0) { acc.dates.splice(idx, 1); toast('已取消今日标记'); }
      else { acc.dates.push(tk); toast('已标记今日签到'); }
      save(); renderAll();
      return;
    }

    var cpBtn = e.target.closest('button[data-copyphone]');
    if (cpBtn) {
      var ph = cpBtn.dataset.copyphone;
      if (navigator.clipboard) navigator.clipboard.writeText(ph).then(function () { toast('手机号已复制') });
      else toast('手机号：' + ph);
      return;
    }

    var delBtn = e.target.closest('button[data-del]');
    if (delBtn) {
      if (confirm('确定删除这个账号及其签到记录吗？')) {
        data.accounts = data.accounts.filter(function (a) { return a.id !== delBtn.dataset.del; });
        save(); renderAll(); toast('已删除'); focusAddForm();
      }
    }
  });

  // 客户端路径设置
  function loadPath() {
    window.buddyApi.getClientPath().then(function (p) {
      document.getElementById('clientPath').value = p || '';
    });
  }
  document.getElementById('pathSave').addEventListener('click', function () {
    var p = document.getElementById('clientPath').value.trim();
    window.buddyApi.setClientPath(p).then(function (actual) {
      document.getElementById('clientPath').value = actual || '';
      toast(p ? '路径已保存' : '已恢复自动探测');
    });
  });
  document.getElementById('pathReset').addEventListener('click', function () {
    window.buddyApi.setClientPath('').then(function (actual) {
      document.getElementById('clientPath').value = actual || '';
      toast('已重新探测');
    });
  });

  // 数据管理
  document.getElementById('exportBtn').addEventListener('click', function () {
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'buddy-desktop-backup.json';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href) }, 1000);
    toast('已导出');
  });
  document.getElementById('importBtn').addEventListener('click', function () {
    document.getElementById('importFile').click();
  });
  document.getElementById('importFile').addEventListener('change', function (e) {
    var f = e.target.files[0];
    if (!f) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        var d = JSON.parse(r.result);
        data = {
          accounts: (d.accounts || []).map(function (a, i) {
            return { id: a.id || ('imp' + Date.now() + i), name: a.name || '未命名', phone: a.phone || '', note: a.note || '', uid: a.uid || '', dates: a.dates || [] };
          }),
          theme: d.theme || 'light'
        };
        applyTheme(); save(); renderAll(); toast('导入成功');
      } catch (err) { toast('文件格式不正确'); }
    };
    r.readAsText(f);
    e.target.value = '';
  });
  document.getElementById('clearBtn').addEventListener('click', function () {
    if (confirm('确定清空所有账号数据吗？此操作不可撤销。')) {
      data = { accounts: [], theme: data.theme };
      save(); renderAll(); toast('已清空'); focusAddForm();
    }
  });

  // 初始化
  window.buddyApi.getData().then(function (d) {
    data = d || data;
    applyTheme(); renderAll(); loadPath();
  });
})();
