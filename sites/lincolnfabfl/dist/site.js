/* Lincoln Welding & Fabrication — menu + form validation. No dependencies. */
(function () {
  "use strict";

  /* Old single-page links (lincolnfabfl.com/#/quote etc.) land on the new pages */
  var legacy = { "#/services": "/services/", "#/work": "/work/", "#/about": "/about/", "#/quote": "/contact/", "#/crew": "/contact/crew/", "#/subcontractors": "/contact/subcontractors/" };
  if (location.pathname === "/" && legacy[location.hash]) { location.replace(legacy[location.hash]); return; }

  /* Home: header sits on the hero photo, turns solid once the photo scrolls away */
  var hero = document.querySelector(".home .hero"), hdr = document.querySelector(".site-header");
  if (hero && hdr && "IntersectionObserver" in window) {
    new IntersectionObserver(function (e) { hdr.classList.toggle("solid", !e[0].isIntersecting); },
      { rootMargin: "-68px 0px 0px 0px" }).observe(hero);
  }

  /* ---------- Mobile menu ---------- */
  var btn = document.querySelector(".menu-btn");
  var sheet = document.getElementById("menu");
  if (btn && sheet) {
    var lastFocus = null;
    var focusables = function () {
      return [btn].concat(Array.prototype.slice.call(sheet.querySelectorAll("a[href]")));
    };
    var setOpen = function (open) {
      btn.setAttribute("aria-expanded", String(open));
      btn.querySelector(".menu-label").textContent = open ? "Close" : "Menu";
      sheet.classList.toggle("open", open);
      sheet.inert = !open;
      document.body.classList.toggle("menu-open", open);
      if (open) {
        lastFocus = document.activeElement;
        var first = sheet.querySelector("a[href]");
        if (first) first.focus();
      } else if (lastFocus) {
        btn.focus();
      }
    };
    sheet.inert = true;
    btn.addEventListener("click", function () {
      setOpen(btn.getAttribute("aria-expanded") !== "true");
    });
    document.addEventListener("keydown", function (e) {
      if (btn.getAttribute("aria-expanded") !== "true") return;
      if (e.key === "Escape") { setOpen(false); return; }
      if (e.key === "Tab") {
        var f = focusables(), i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    });
    window.matchMedia("(min-width:1081px)").addEventListener("change", function (m) {
      if (m.matches) setOpen(false);
    });
  }

  /* ---------- Forms: inline validation, then a real POST to Netlify Forms ---------- */
  var messages = {
    valueMissing: function (label) { return "Enter " + label + "."; },
    select: function (label) { return "Choose " + label + "."; },
    email: "Enter an email address like name@company.com.",
    tel: "Enter a phone number with area code, like (813) 555-0142."
  };

  Array.prototype.forEach.call(document.querySelectorAll("form.lead"), function (form) {
    var alertBox = form.querySelector(".form-alert");
    var submit = form.querySelector("button[type=submit]");

    var check = function (el) {
      var err = document.getElementById(el.id + "-err");
      var label = el.getAttribute("data-label") || "this";
      var msg = "";
      var v = (el.value || "").trim();
      if (el.required && !v) {
        msg = el.tagName === "SELECT" ? messages.select(label) : messages.valueMissing(label);
      } else if (v && el.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) {
        msg = messages.email;
      } else if (v && el.type === "tel" && v.replace(/\D/g, "").length < 10) {
        msg = messages.tel;
      }
      if (err) err.textContent = msg;
      if (msg) el.setAttribute("aria-invalid", "true");
      else el.removeAttribute("aria-invalid");
      return !msg;
    };

    var fields = Array.prototype.slice.call(form.querySelectorAll("input:not([type=hidden]),select,textarea"))
      .filter(function (el) { return el.name !== "bot-field"; });

    fields.forEach(function (el) {
      el.addEventListener("blur", function () { if (el.value.trim() || el.hasAttribute("aria-invalid")) check(el); });
      el.addEventListener("input", function () { if (el.hasAttribute("aria-invalid")) check(el); });
      el.addEventListener("change", function () { if (el.hasAttribute("aria-invalid")) check(el); });
    });

    form.addEventListener("submit", function (e) {
      var bad = fields.filter(function (el) { return !check(el); });
      if (bad.length) {
        e.preventDefault();
        if (alertBox) {
          alertBox.hidden = false;
          alertBox.textContent = bad.length === 1
            ? "One field needs fixing before this can send."
            : bad.length + " fields need fixing before this can send.";
        }
        bad[0].focus();
        return;
      }
      if (alertBox) alertBox.hidden = true;
      submit.setAttribute("aria-busy", "true");
      submit.querySelector(".lbl").textContent = "Sending…";
    });

    /* Back/forward cache: reset the button if the visitor returns to the page */
    window.addEventListener("pageshow", function () {
      submit.removeAttribute("aria-busy");
      submit.querySelector(".lbl").textContent = submit.getAttribute("data-label");
    });
  });
})();
