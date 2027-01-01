'use strict';

/**
 * The only payment pages the site will link to. The support page and the admin panel both use this,
 * so a changed link in site-data.json can't send supporters to an unknown site.
 */
window.paymentGateway = (function () {
  const HOSTS = {
    'razorpay.com': 'Razorpay',
    'razorpay.me': 'Razorpay',
    'rzp.io': 'Razorpay',
    'cashfree.com': 'Cashfree',
    'instamojo.com': 'Instamojo',
    'imjo.in': 'Instamojo',
    'buymeacoffee.com': 'Buy Me a Coffee',
    'ko-fi.com': 'Ko-fi'
  };

  /** The gateway's name, or '' when the address isn't on a known payment site. */
  return function (address) {
    let url;
    try {
      url = new URL(address);
    } catch {
      return '';
    }
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    if (url.hostname === 'github.com') return url.pathname.startsWith('/sponsors/') ? 'GitHub Sponsors' : '';
    const host = Object.keys(HOSTS).find((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
    return host ? HOSTS[host] : '';
  };
})();
