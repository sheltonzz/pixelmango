// Never trust return_url query parameters as proof of payment.
history.replaceState(null,'',location.pathname);
document.getElementById('payment-orders').onclick=()=>window.PixelMangoPayments.orders();
window.PixelMangoPayments.orders();
