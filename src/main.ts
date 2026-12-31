import {createDesk} from './server.ts'
const port = Number(process.env.PORT || 3000)
createDesk().server.listen(port,'0.0.0.0',()=>console.log('Relay at http://127.0.0.1:3180'))
