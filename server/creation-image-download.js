// Only saved images belonging to the signed-in user may be downloaded.
module.exports = function registerCreationImageDownload(app, {currentUser, readCreations, downloadImage}) {
 app.post('/api/creations/image-download', async (req, res) => {
  const userId = currentUser().id;
  const source = req.body?.imageUrl;
  const db = readCreations();
  const records = [...Object.values(db.latest?.[userId] || {}), ...(db.favorites || []).filter(record => record.userId === userId)];
  if (typeof source !== 'string' || !records.some(record => record.output?.imageUrl === source)) {
   return res.status(404).json({success:false,error:'图片未保存或不属于当前账号，请稍后重试'});
  }
  try {
   const {buffer, mime} = await downloadImage(source);
   res.set('Content-Type', mime).set('Cache-Control', 'private, no-store').set('X-Content-Type-Options', 'nosniff').send(buffer);
  } catch (error) {
   res.status(502).json({success:false,error:error.message || '原图读取失败，请稍后重试'});
  }
 });
};
