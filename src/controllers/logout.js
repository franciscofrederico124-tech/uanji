export default function logout(req, res) {

    if (!req.session?.authenticated) {
        return res.redirect('/login');
    }
    
    req.session.destroy((error) => {
        if (error) {
            console.error('Erro ao terminar sessão:', error);
        }

        res.clearCookie('connect.sid');
        return res.redirect('/login');
    });
}