export function photoCropRect(width,height,zoom=1,horizontal=.5,vertical=.38) {
  const ratio = 5 / 7;
  let cropWidth = width, cropHeight = height;
  if (width / height > ratio) cropWidth = height * ratio;
  else cropHeight = width / ratio;
  cropWidth /= zoom; cropHeight /= zoom;
  return {x:(width-cropWidth)*horizontal,y:(height-cropHeight)*vertical,width:cropWidth,height:cropHeight};
}
export async function cropProfilePhoto(file) {
  if (!file || !["image/jpeg","image/png","image/webp"].includes(file.type)) throw Error("请选择 JPG、PNG 或 WebP 图片。");
  if (file.size > 8*1024*1024) throw Error("照片超过 8 MB，请先压缩。");
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve,reject) => {
      const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(Error("照片无法读取。")); image.src = url;
    });
    const dialog = document.getElementById("photoCropDialog"), canvas = document.getElementById("photoCropCanvas");
    const zoom = document.getElementById("photoCropZoom"), horizontal = document.getElementById("photoCropHorizontal"), vertical = document.getElementById("photoCropVertical");
    zoom.value = "1"; horizontal.value = ".5"; vertical.value = ".38";
    const rect = () => photoCropRect(image.naturalWidth,image.naturalHeight,+zoom.value,+horizontal.value,+vertical.value);
    const draw = () => {
      const crop = rect(), context = canvas.getContext("2d");
      context.clearRect(0,0,canvas.width,canvas.height);
      context.drawImage(image,crop.x,crop.y,crop.width,crop.height,0,0,canvas.width,canvas.height);
    };
    for (const slider of [zoom,horizontal,vertical]) slider.addEventListener("input",draw);
    draw(); dialog.showModal();
    try {
      await new Promise((resolve,reject) => {
        const closed = () => { dialog.removeEventListener("close",closed); dialog.returnValue === "save" ? resolve() : reject(Error("已取消裁剪。")); };
        dialog.addEventListener("close",closed);
      });
      const output = document.createElement("canvas"); output.width = 500; output.height = 700;
      const context = output.getContext("2d",{alpha:false}), crop = rect();
      context.fillStyle = "#fff"; context.fillRect(0,0,500,700);
      context.drawImage(image,crop.x,crop.y,crop.width,crop.height,0,0,500,700);
      return output.toDataURL("image/jpeg",.86);
    } finally { for (const slider of [zoom,horizontal,vertical]) slider.removeEventListener("input",draw); }
  } finally { URL.revokeObjectURL(url); }
}
