function multiply(a,b) {
  return [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
}
export async function pdfPortraitBlocks(page,pdfjs,pageNumber,blockCount) {
  const canvas = document.createElement("canvas");
  if (!canvas.getContext || !pdfjs.OPS) return [];
  const viewport = page.getViewport({scale:1}), operators = await page.getOperatorList(), candidates = [];
  let matrix = [1,0,0,1,0,0]; const stack = [];
  for (let index=0;index<operators.fnArray.length;index++) {
    const operation = operators.fnArray[index], args = operators.argsArray[index];
    if (operation === pdfjs.OPS.save) stack.push([...matrix]);
    else if (operation === pdfjs.OPS.restore) matrix = stack.pop() || [1,0,0,1,0,0];
    else if (operation === pdfjs.OPS.transform) matrix = multiply(matrix,args);
    else if (operation === pdfjs.OPS.paintImageXObject) {
      const width = Math.hypot(matrix[0],matrix[1]), height = Math.hypot(matrix[2],matrix[3]);
      const y = viewport.height - matrix[5] - height;
      if (width/height < .55 || width/height > .9 || width < 25 || width > viewport.width*.25 || y > viewport.height*.3 || matrix[1] !== 0 || matrix[2] !== 0) continue;
      const image = await new Promise(resolve => page.objs.get(args[0],resolve));
      if (!image || image.width*image.height > 30_000_000) continue;
      canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext("2d");
      if (image.bitmap) context.drawImage(image.bitmap,0,0);
      else if (image.data) {
        const pixels = context.createImageData(image.width,image.height), source = image.data;
        if (source.length === pixels.data.length) pixels.data.set(source);
        else if (source.length === image.width*image.height*3) {
          for (let pixel=0;pixel<image.width*image.height;pixel++) { pixels.data[pixel*4]=source[pixel*3];pixels.data[pixel*4+1]=source[pixel*3+1];pixels.data[pixel*4+2]=source[pixel*3+2];pixels.data[pixel*4+3]=255; }
        } else continue;
        context.putImageData(pixels,0,0);
      } else continue;
      const output = document.createElement("canvas");
      const scale = Math.min(1,500/image.width,700/image.height);
      output.width = Math.round(image.width*scale); output.height = Math.round(image.height*scale);
      output.getContext("2d").drawImage(canvas,0,0,output.width,output.height);
      candidates.push({id:`p${pageNumber}-image${blockCount+candidates.length+1}`,page:pageNumber,text:"",bbox:[matrix[4],y,matrix[4]+width,y+height],blockType:"image",confidence:.65,sourceMethod:"pdfjs_image",readingOrder:blockCount+candidates.length,photo:output.toDataURL("image/jpeg",.86)});
    }
  }
  return candidates;
}
export async function docxPortraitBlocks(archive,blockCount) {
  if (typeof createImageBitmap !== "function") return [];
  const candidates = [];
  for (const [name,entry] of Object.entries(archive.files)) {
    if (!/^word\/media\/.+\.(?:png|jpe?g|webp)$/i.test(name) || entry._data?.uncompressedSize > 8*1024*1024) continue;
    const image = await createImageBitmap(new Blob([await entry.async("uint8array")]));
    try {
      if (image.width/image.height < .55 || image.width/image.height > .9 || image.width*image.height > 30_000_000) continue;
      const canvas = document.createElement("canvas"), scale = Math.min(1,500/image.width,700/image.height);
      canvas.width = Math.round(image.width*scale);canvas.height = Math.round(image.height*scale);
      canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
      candidates.push({id:`p1-image${blockCount+candidates.length+1}`,page:1,text:"",bbox:null,blockType:"image",confidence:.6,sourceMethod:"docx_image",readingOrder:blockCount+candidates.length,photo:canvas.toDataURL("image/jpeg",.86)});
    } finally { image.close(); }
  }
  return candidates;
}
