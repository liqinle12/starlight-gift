这是静态部署包：不能包含 server.js，所以「复制专属链接」里的照片打包功能不可用（会退回文字链接）。
照片请放在 assets/ 并在 deploy.json 里通过 photos 指定，会被烘焙进页面。