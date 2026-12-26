// Viết kiểu ES5 để chạy được trên trình duyệt Kindle.
(function () {
  var items = [], score = 0, total = 0, box = document.getElementById('q');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function pick(n) { return Math.floor(Math.random() * n); }
  function thumb(file) {
    return 'https://commons.wikimedia.org/wiki/Special:FilePath/' + encodeURIComponent(file.replace(/ /g, '_')) + '?width=200';
  }

  function ask() {
    var it = items[pick(items.length)];
    var opts = [it];
    var guard = 0;
    while (opts.length < 4 && guard++ < 200) {
      var o = items[pick(items.length)];
      var dup = false;
      for (var i = 0; i < opts.length; i++) if (opts[i].a === o.a) dup = true;
      if (!dup) opts.push(o);
    }
    for (var j = opts.length - 1; j > 0; j--) { var k = pick(j + 1); var t = opts[j]; opts[j] = opts[k]; opts[k] = t; }
    var html = '<p><b>Đường nào mang tên người này?</b></p>';
    if (it.img) html += '<img id="img" src="' + esc(thumb(it.img)) + '" alt="">';
    html += '<p>' + esc(it.d || '') + (it.y ? ' (' + esc(it.y) + ')' : '') + '</p>';
    for (var m = 0; m < opts.length; m++) html += '<button class="opt" data-i="' + m + '">' + esc(opts[m].n) + '</button>';
    html += '<div id="after"></div>';
    box.innerHTML = html;
    var btns = box.getElementsByTagName('button');
    for (var b = 0; b < btns.length; b++) {
      btns[b].onclick = function () {
        if (box.getAttribute('data-done')) return;
        box.setAttribute('data-done', '1');
        var chosen = opts[Number(this.getAttribute('data-i'))];
        total++;
        if (chosen.a === it.a) score++;
        for (var x = 0; x < btns.length; x++) {
          var oi = opts[Number(btns[x].getAttribute('data-i'))];
          if (oi.a === it.a) btns[x].className = 'opt ok';
          else if (btns[x] === this) btns[x].className = 'opt bad';
        }
        document.getElementById('score').innerHTML = score;
        document.getElementById('total').innerHTML = total;
        var after = (chosen.a === it.a ? '<p><b>Đúng rồi!</b>' : '<p><b>Chưa đúng.</b>') + ' Đó là ' + esc(it.a) + ', có đường ở ' + esc(it.c.join(', ')) + '.';
        if (it.wp) after += ' <a href="https://vi.wikipedia.org/wiki/' + encodeURIComponent(it.wp.replace(/ /g, '_')) + '">Đọc thêm</a>';
        after += '</p><button id="next">Câu tiếp</button>';
        document.getElementById('after').innerHTML = after;
        document.getElementById('next').onclick = function () { box.removeAttribute('data-done'); ask(); };
      };
    }
  }

  var xhr = new XMLHttpRequest();
  xhr.open('GET', 'data/quiz.json', true);
  xhr.onreadystatechange = function () {
    if (xhr.readyState !== 4) return;
    try { items = JSON.parse(xhr.responseText); } catch (e) { items = []; }
    if (xhr.status !== 200 || items.length < 4) {
      box.innerHTML = '<p>Chưa có dữ liệu đố vui. Dữ liệu được dựng lại mỗi tuần.</p>';
      return;
    }
    ask();
  };
  xhr.send();
})();
